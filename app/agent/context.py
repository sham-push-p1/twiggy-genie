"""Resolve references to suggestions and previously ordered dishes, never to a checkout token."""
import re

from sqlalchemy import select

from app.agent.parser import parse_intent
from app.db.models import Dish, Order


def resolve_choice(db, user, message, ids):
    low = message.lower().strip().strip(".!?")
    if re.fullmatch(r"(?:order |show |get |suggest )?(?:me )?(?:my |the )?(?:usual|usual order|last order|same again|order again|reorder)", low):
        last = db.scalar(select(Order).where(Order.user_id == user.id, Order.status != "CANCELLED")
                         .order_by(Order.created_at.desc()).limit(1))
        if not last:
            return {"question": "No previous order yet. What would you like to try?"}
        if len(last.items) != 1:
            names = ", ".join(i.name for i in last.items)
            return {"question": f"Your last order included {names}. Which dish would you like?"}
        return {"id": last.items[0].dish_id, "message": "suggest food"}
    # Limit shorthand to whole phrases. A qualified or negative reply must never
    # be shortened to a command that discards the user's additional conditions.
    ref = re.fullmatch(
        r"(?:please )?(?:(?:order|add|get|choose|pick|take|i(?:'ll| will) have|let's try)(?: me)? )?"
        r"(?:(?:the|option|number|dish) )?(it|that|this|first|second|third|1st|2nd|3rd|1|2|3)"
        r"(?: one| option| dish| delivery)?(?: to (?:my |the )?cart)?(?:,? please)?", low)
    if ref:
        index = {"second": 1, "2nd": 1, "2": 1, "third": 2, "3rd": 2, "3": 2}.get(ref[1], 0)
        if not ids:
            return {"question": "Which dish should I add? Tell me its name or ask for suggestions."}
        if index >= len(ids) or (ref[1] in ("it", "this", "that") and len(ids) > 1):
            return {"question": "Which suggestion do you mean? Say the dish name or its number."}
        return {"id": ids[index], "message": "order selected dish"}
    if re.fullmatch(r"(?:show me |suggest |what is |which is |which one is )?(?:the )?"
                    r"(?:cheapest|cheaper|fastest|quickest|best rated)(?: one| option| dish| delivery)?", low):
        if not ids:
            return {"question": "What would you like to compare? Ask for a few dishes first."}
        return {"compare": ids, "message": "suggest food", "metric":
                "eta_minutes" if re.search("fastest|quickest", low) else
                "rating" if "rated" in low else "price_paise"}
    if not ids:
        return {}
    intent = parse_intent(message)
    if intent.kind == "order" and intent.dish_query and not intent.browsing:
        matches = db.scalars(select(Dish).where(Dish.id.in_(ids))).all()
        matches = [d for d in matches if intent.dish_query in d.name.lower()]
        if len(matches) == 1:
            return {"id": matches[0].id}
    return {}
