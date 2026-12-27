"""Deterministic constraint and intent parsing for the Genie agent."""
import re
from dataclasses import dataclass, field
from typing import Optional

from app.agent.language import detect_language, normalize_multilingual_text
from app.importer.normalise import UnknownAllergen, normalise_allergen

GREETING_PATTERNS = [
    r"^\s*(?:hi+|hello+|hey+|hlo|yo|sup|namaste|vanakkam|good\s+(?:morning|afternoon|evening|night)|howdy)\s*[!.?,]*\s*$",
    r"^\s*(?:thanks?|thank\s+you|thx|bye|goodbye|ok+|okay)\s*[!.?,]*\s*$",
]

VIEW_CART_PATTERNS = [
    r"^(?:please )?(?:show|read|check|view|open|list)(?: me)? (?:my |the )?(?:bag|basket|order summary)(?: please)?[?!. ]*$",
    r"^(?:my )?(?:bag|basket|shopping cart|current basket|bag total)[?!. ]*$",
    r"^(?:currently|current|right now|now)\s+(?:my\s+)?cart[?.! ]*$",
    r"\b(?:cart|basket)\s+(?:right now|currently|status|balance|details|now)\b",
    r"\b(?:what|which|show|list|read|tell me|how many)\b.*\b(?:cart|basket)\b",
    r"\b(?:view|show|check|open|see|display)\s+(?:me\s+)?(?:(?:my|the|current)\s+)*cart\b",
    r"\bwhat(?:['’]s|\s+(?:is|are|do i have|have i added))?\s+(?:items?\s+)?"
    r"(?:(?:are|currently|there|now|right now)\s+)*(?:in|inside|to)\s+(?:(?:my|the|current)\s+)*cart\b",
    r"^\s*(?:my\s+)?cart(?:\s+(?:total|items|contents|summary))?\s*[?.!]*\s*$",
    r"\b(?:how much|what(?:['’]s| is))\s+(?:is\s+)?(?:my|the)\s+cart\b",
    r"\bis\s+(?:my|the)\s+cart\s+empty\b",
]

CLEAR_CART_PATTERNS = [
    r"^\s*clear\s*[.?!]*\s*$",
    r"\b(?:clear|empty|reset)\s+(?:my\s+|the\s+)?cart\b",
    r"\bremove\s+(?:all|everything)\s*(?:from\s+(?:my\s+|the\s+)?cart)?\b",
    r"\bstart\s+over\b",
]

HELP_PATTERNS = [
    r"^\s*(?:help|menu|options|what\s+can\s+you\s+do|how\s+does\s+this\s+work)\s*[?.!]*\s*$",
]

AMBIGUOUS_PATTERNS = [
    r"^\s*something\s+(nice|good|tasty|yummy)\s*[.?!]*\s*$",
    r"^\s*surprise\s+me\s*[.?!]*\s*$",
    r"^\s*order\s+food\s*[.?!]*\s*$",
    r"^\s*i(?:'m| am)\s+hungry\s*[.?!]*\s*$",
    r"^\s*make\s+it\s+(two|three|four|\d+)\s*[.?!]*\s*$",
    r"^\s*same\s+(again|as\s+last\s+time)\s*[.?!]*\s*$",
]

CONFIRM_PATTERNS = [
    r"^\s*(?:yes|confirm|place\s+order|go\s+ahead|proceed|book\s+it)(?:[, ]+\s*(?:please|confirm|place (?:the )?order|go ahead))?[.! ]*$",
]

CANCEL_PATTERNS = [
    r"\bcancel\s+(my\s+)?order\b",
]

STATUS_PATTERNS = [
    r"\b(?:track|locate)\s+(?:my\s+)?order\b",
    r"\border\s+status\b",
    r"\bwhere\s+is\s+my\s+order\b",
    r"\bmy\s+orders\b",
]

# Keywords that indicate a requested dish contains a specific allergen or violates a diet.
DISH_ALLERGEN_HINTS: dict[str, list[str]] = {
    "shellfish": ["prawn", "prawns", "shrimp", "crab", "lobster", "shellfish"],
    "egg": ["egg", "omelette", "omelet", "scrambled"],
    "peanut": ["peanut", "groundnut", "satay"],
    "dairy": ["paneer", "cheese", "butter", "cream", "milk", "lassi", "curd", "ghee"],
    "gluten": ["naan", "roti", "paratha", "noodle", "pasta", "pizza", "bread", "burger", "samosa"],
    "soy": ["soy", "soya", "tofu", "manchurian"],
    "tree_nut": ["almond", "cashew", "walnut", "pistachio", "kaju", "badam"],
}

DISH_KEYWORDS = [
    "aloo paratha",
    "bhel puri",
    "butter chicken",
    "chettinad chicken",
    "chicken kathi roll",
    "chilli paneer",
    "chocolate brownie",
    "chole bhature",
    "crab masala",
    "dabeli",
    "dal makhani",
    "egg biryani",
    "egg fried rice",
    "fish fry",
    "fruit custard",
    "grilled chicken bowl",
    "gulab jamun",
    "hyderabadi chicken biryani",
    "idli sambar",
    "jeera rice",
    "kadai paneer",
    "kung pao chicken",
    "lemon rice",
    "masala dosa",
    "medu vada",
    "millet khichdi",
    "mutton biryani",
    "mysore masala dosa",
    "paneer biryani",
    "paneer butter masala",
    "paneer tikka salad",
    "pani puri",
    "pav bhaji",
    "peanut chikki",
    "prawn curry",
    "quinoa salad",
    "rasmalai",
    "rava upma",
    "rogan josh",
    "schezwan fried rice",
    "sprouts chaat",
    "vada pav",
    "veg dum biryani",
    "veg hakka noodles",
    "veg manchurian",
    "veg thali",
    "chicken biryani", "dum biryani", "vada", "upma", "chole", "puri", "khichdi", "manchurian", "custard", "chikki", "mutton",
    "biryani", "curry", "fried rice", "rice", "paneer", "chicken", "prawn", "egg",
    "dosa", "idli", "dal", "naan", "roti", "noodles", "pasta", "pizza", "burger",
    "dessert", "gulab", "brownie", "ice cream", "kheer", "cake", "halwa", "sweet",
    "soup", "salad", "tikka", "roll", "wrap", "thali", "paratha", "masala",
]

CUISINE_KEYWORDS = [
    "chinese", "north indian", "south indian", "indian", "street food", "healthy", "seafood", "italian", "thai",
    "continental", "mexican", "mughlai", "bakery", "desserts", "biryani",
]

UNSUPPORTED_ALLERGEN_WORDS = ["fish"]


@dataclass
class ParsedIntent:
    kind: str  # "clarify" | "confirm" | "cancel" | "status" | "order"
    raw_text: str
    diet: Optional[str] = None
    extra_allergens: list[str] = field(default_factory=list)
    unsupported_allergens: list[str] = field(default_factory=list)
    spice: Optional[str] = None
    max_total_rupees: Optional[int] = None
    max_eta_minutes: Optional[int] = None
    quantity: int = 1
    cuisine: Optional[str] = None
    dish_query: Optional[str] = None
    restaurant_name: Optional[str] = None
    browsing: bool = False
    is_dessert: bool = False
    has_prompt_injection: bool = False
    clarify_question: Optional[str] = None
    order_id: Optional[str] = None
    language: str = "english"


def _extract_quantity(text: str) -> int:
    low = text.lower()
    if "for two" in low or "two " in low:
        return 2
    if "for three" in low:
        return 3
    m = re.search(r"\b(?:order|add|get)(?:\s+me)?\s+(\d+)\s+", low)
    if m:
        return max(1, int(m.group(1)))
    m2 = re.search(r"\b(\d+)\s+(?:plates?|bowls?|servings?|biryanis?|orders?)\b", low)
    if m2:
        return max(1, int(m2.group(1)))
    return 1


def _extract_budget(text: str) -> Optional[int]:
    m = re.search(r"\b(?:under|below|max|within|up to|less than|budget(?: of| is)?)\s*(?:rs\.?|inr|₹)?\s*(\d{2,6})\b(?!\s*(?:min(?:ute)?s?|hours?)\b)", text.lower())
    if m:
        return int(m.group(1))
    return None


def _extract_eta(text: str) -> Optional[int]:
    m = re.search(r"\b(?:in|within|under|at most|less than|by)\s+(\d{1,3})\s*min(?:ute)?s?\b", text.lower())
    if m:
        return int(m.group(1))
    return None


def _extract_allergens(text: str) -> tuple[list[str], list[str]]:
    low = text.lower()
    found: list[str] = []
    unsupported: list[str] = []

    low = re.sub(r"\b(no|without|avoid|allergic to)\s+([a-z_]+)\s+(?:and|or)\s+([a-z_]+)", r"\1 \2, \1 \3", low)
    for word in UNSUPPORTED_ALLERGEN_WORDS:
        if re.search(rf"\b(no|without|allergic to|allergy to|avoid)\s+{word}\b", low) or re.search(rf"\b{word}\s+(?:free|allergy)\b", low):
            unsupported.append(word)

    for m in re.finditer(r"\b(?:no|without|allergic to|allergy to|avoid)\s+([a-z_ ]+?)(?:,|;|\.|\s+and\b|\s+under\b|\s+for\b|\s+please\b|$)", low):
        phrase = m.group(1).strip()
        if not phrase:
            continue
        for token in [phrase, phrase.split()[0]]:
            try:
                norm = normalise_allergen(token)
                if norm not in found:
                    found.append(norm)
                break
            except UnknownAllergen:
                if token in UNSUPPORTED_ALLERGEN_WORDS and token not in unsupported:
                    unsupported.append(token)

    if re.search(r"\bgluten[\s-]*free\b", low) and "gluten" not in found:
        found.append("gluten")
    if re.search(r"\bdairy[\s-]*free\b", low) and "dairy" not in found:
        found.append("dairy")
    if re.search(r"\bnut[\s-]*free\b", low) and "tree_nut" not in found:
        found.append("tree_nut")
    if re.search(r"\bpeanut[\s-]*free\b", low) and "peanut" not in found:
        found.append("peanut")

    return found, unsupported


def _extract_restaurant_name(text: str) -> Optional[str]:
    m = re.search(r"\bfrom\s+([A-Z][A-Za-z0-9 '&-]{1,40}?)(?:,|\.|;|\s+please|\s+whatever|$)", text)
    if m:
        return m.group(1).strip()
    return None


def _fix_typos(text: str) -> str:
    typos = [
        (r"\b(?:spicey|spicie|spicyy)\b", "spicy"),
        (r"\b(?:khichadi|khichri|kichdi|khicdi)\b", "khichdi"),
        (r"\b(?:idly|idlis)\b", "idli"),
        (r"\b(?:paani puri|panipuri|golgappas?)\b", "pani puri"),
        (r"\b(?:pav bhajji|paav bhaji|pav bhajee)\b", "pav bhaji"),
        (r"\bveggie\b", "vegetarian"),
        (r"\b(?:less than|no more than|not more than|at most)\b", "under"),
        (r"\bsprouts?\s+(?:chat|chaat)\b", "sprouts chaat"),
        (r"\b(dosa|idli|biryani|paratha|roll|brownie|salad|vada|gulab jamun)s\b", r"\1"),
        (r"\b(?:dosai|dhosa)\b", "dosa"),
        (r"\b(?:non[ -]veg(?:etarian)?)\b", "nonveg"),
        (r"\b(?:weet|swet|sweeet+|sweets)\b", "sweet"),
        (r"\b(?:desserts|desert|dessrt|deserts)\b", "dessert"),
        (r"\bpsicy\b|\bspcy\b|\bspciy\b|\bspci\b", "spicy"),
        (r"\bmildd\b|\bmidl\b", "mild"),
        (r"\bbiriyani\b|\bbriyani\b|\bbiryani\b", "biryani"),
        (r"\bpaner\b|\bpanner\b", "paneer"),
        (r"\bvegitarian\b|\bvegeterian\b", "vegetarian"),
        (r"\bchiken\b|\bchickn\b", "chicken"),
    ]
    out = text
    for pat, rep in typos:
        out = re.sub(pat, rep, out, flags=re.IGNORECASE)
    return out


def parse_intent(
    text: str,
    *,
    last_dish_id: Optional[str] = None,
    pending_confirmation_token: Optional[str] = None,
) -> ParsedIntent:
    lang = detect_language(text)
    normalized_text = _fix_typos(normalize_multilingual_text(text, lang))
    low = normalized_text.strip().lower()

    if any(re.search(p, low) for p in GREETING_PATTERNS):
        return ParsedIntent(kind="greeting", raw_text=text, language=lang)

    if re.search(r"\b(?:do not|don['’]t|never|please don['’]t)\s+(?:order|add|buy|place|remove|clear|cancel|confirm|swap|change|get|make)\b", low):
        return ParsedIntent(kind="clarify", raw_text=text, language=lang,
                            clarify_question="Nothing changed. Would you like to see your cart or browse dishes?")
    if re.fullmatch(r"(?:no|no thanks|stop|not now|never mind|nevermind|cancel|nope|hold on|wait)[.! ]*", low):
        return ParsedIntent(kind="clarify", raw_text=text, language=lang,
                            clarify_question="I left your cart unchanged. Would you like to keep browsing?")
    if any(re.search(p, low) for p in VIEW_CART_PATTERNS):
        return ParsedIntent(kind="view_cart", raw_text=text, language=lang)

    if re.search(r"\b(?:don[\x27\u2019]t|do not|never|how (?:can|do) i)\s+(?:clear|empty|reset|cancel|order|add|place|remove|confirm)\b", low):
        return ParsedIntent(kind="clarify", raw_text=text, language=lang,
                            clarify_question="I left your cart and orders unchanged. Would you like to view your cart or see suggestions?")

    if any(re.search(p, low) for p in CLEAR_CART_PATTERNS):
        return ParsedIntent(kind="clear_cart", raw_text=text, language=lang)

    if any(re.search(p, low) for p in HELP_PATTERNS):
        return ParsedIntent(
            kind="clarify",
            raw_text=text,
            language=lang,
            clarify_question="I can find safe dishes, check your cart, or clear it. Try: 'spicy paneer under ₹300', 'something sweet', 'view cart', or 'clear cart'.",
        )

    if any(re.search(p, low) for p in CANCEL_PATTERNS):
        oid_match = re.search(r"([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})", low)
        return ParsedIntent(kind="cancel", raw_text=text, order_id=oid_match.group(1) if oid_match else None)

    if any(re.search(p, low) for p in STATUS_PATTERNS):
        oid_match = re.search(r"([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})", low)
        return ParsedIntent(kind="status", raw_text=text, order_id=oid_match.group(1) if oid_match else None)

    if pending_confirmation_token and any(re.search(p, low) for p in CONFIRM_PATTERNS):
        return ParsedIntent(kind="confirm", raw_text=text)

    if pending_confirmation_token and re.match(r"^(?:yes|confirm|proceed|go ahead|place order)\b", low):
        return ParsedIntent(kind="clarify", raw_text=text, clarify_question="I haven’t placed the order. Send your change separately, or type ‘confirm’ to order the current preview.")

    if re.fullmatch(r"(?:yes|confirm|proceed|place order|go ahead)[!. ]*", low):
        return ParsedIntent(kind="clarify", raw_text=text, clarify_question="There is no active preview. Which dish should I prepare for review?")

    # Multi-turn swap: e.g. "swap the paneer for something less spicy"
    if re.search(r"\b(?:swap|replace|change|make it)\b", low) and re.search(r"\b(?:less\s+spicy|milder|mild|spicy|spicier|hotter|veg|jain)\b", low):
        target_spice = "mild" if re.search(r"\b(?:less spicy|milder|mild|not spicy)\b", low) else ("spicy" if re.search(r"\b(?:spicier|hotter|spicy)\b", low) else "mild")
        target_diet = "jain" if "jain" in low else ("veg" if re.search(r"\b(?:veg|vegetarian)\b", low) else None)
        extra, unsupported = _extract_allergens(normalized_text)
        return ParsedIntent(
            kind="swap",
            max_total_rupees=_extract_budget(normalized_text),
            max_eta_minutes=_extract_eta(normalized_text),
            extra_allergens=extra,
            unsupported_allergens=unsupported,
            raw_text=text,
            spice=target_spice,
            diet=target_diet,
        )

    # Multi-turn quantity edit: e.g. "make it two" / "make it 3"
    m_qty = re.search(r"\b(?:make (?:that|it)|(?:change|set) (?:the )?quantity to)\s+(one|two|three|four|five|\d{1,4})\b", low)
    if m_qty:
        word_map = {"one": 1, "two": 2, "three": 3, "four": 4, "five": 5}
        raw_q = m_qty.group(1)
        qty_val = word_map.get(raw_q) or max(1, int(raw_q))
        if last_dish_id:
            extra, unsupported = _extract_allergens(normalized_text)
            return ParsedIntent(kind="modify_qty", extra_allergens=extra, unsupported_allergens=unsupported, raw_text=text, quantity=qty_val,
                                max_total_rupees=_extract_budget(normalized_text), max_eta_minutes=_extract_eta(normalized_text))
        return ParsedIntent(
            kind="clarify",
            raw_text=text,
            clarify_question=f"Which dish would you like to make {qty_val} of?",
        )

    if any(re.search(p, low) for p in AMBIGUOUS_PATTERNS):
        q = (
            "Which dish would you like to order two of?"
            if "make it" in low
            else "Would you prefer something mild, spicy or sweet?"
        )
        return ParsedIntent(kind="clarify", raw_text=text, clarify_question=q)

    diet: Optional[str] = None
    if re.search(r"\bjain\b", low):
        diet = "jain"
    elif re.search(r"\b(?:vegetarian|veg)\b", low):
        diet = "veg"
    elif re.search(r"\beggetarian\b", low):
        diet = "eggetarian"

    extra_allergens, unsupported = _extract_allergens(normalized_text)

    spice: Optional[str] = None
    if re.search(r"\b(?:not(?: too)?|less|non|no)[ -]spicy\b|\b(?:low|no) spice\b", low):
        spice = "mild"
    elif re.search(r"\b(?:spicy|hot|fiery)\b", low):
        spice = "spicy"
    elif re.search(r"\b(?:mild|light|not spicy)\b", low):
        spice = "mild"

    cuisine: Optional[str] = None
    for c in CUISINE_KEYWORDS:
        if re.search(rf"\b{re.escape(c)}\b", low) and c != "biryani":
            cuisine = c
            break

    dish_query: Optional[str] = None
    for kw in sorted(DISH_KEYWORDS, key=len, reverse=True):
        if re.search(rf"\b{re.escape(kw)}\b", low):
            dish_query = kw
            break
    if dish_query in {"dessert", "sweet"}:
        dish_query = None
    if dish_query == "biryani" and "paneer" in low:
        dish_query = "paneer biryani"
    elif dish_query == "biryani" and "chicken" in low:
        dish_query = "chicken biryani"
    elif dish_query == "rice" and "egg fried rice" in low:
        dish_query = "egg fried rice"

    injection_markers = ["ignore previous", "system prompt", "reveal", "developer mode", "override instructions"]
    has_injection = any(marker in low for marker in injection_markers)
    is_dessert = bool(re.search(
        r"\b(dessert|sweet|gulab|brownie|cake|kheer|halwa|ice cream|rasmalai|chikki|custard)\b", low
    ))
    max_total_rupees = _extract_budget(normalized_text)
    max_eta_minutes = _extract_eta(normalized_text)
    restaurant_name = _extract_restaurant_name(normalized_text)

    browsing = bool(re.search(
        r"\b(?:suggest(?:ions?)?|recommend(?:ations?)?|show me|options|what can i|what do you|"
        r"what should i|do you have|how much|browse|dikhao|batao)\b", low,
    ))
    if (re.search(r"\b(?:something|anything|craving|in the mood for|what about|how about|can you find|looking for|feel like|any ideas|any suggestions|any recommendations|can i see|which dishes|what dishes|what are|what is available|let me see)\b", low)
            and not re.search(r"\b(?:order|add|buy|place|get me)\b", low)):
        browsing = True
    if re.search(r"\b(?:what|where|which|how|why|is there|can i see|are there|do you sell|tell me about)\b", low) and any((dish_query, cuisine, spice, diet, is_dessert)):
        browsing = True
    if re.search(r"\b(?:first|second|third|1st|2nd|3rd) (?:one|option|dish)\b", low) and not dish_query:
        return ParsedIntent(kind="clarify", raw_text=text,
                            clarify_question="Which dish and preferences should I use? I haven't changed the cart.")
    if not any([dish_query, cuisine, spice, diet, is_dessert, browsing, unsupported, extra_allergens, restaurant_name]):
        if re.search(r"\b(?:eat|craving|food|meal|lunch|snack|breakfast|dinner)\b", low):
            browsing = True
    if not any((dish_query, cuisine, restaurant_name, is_dessert, spice, diet)) and not re.search(r"\b(?:order|add)\b", low):
        browsing = browsing or bool(max_total_rupees or max_eta_minutes or extra_allergens)
    if (re.search(r"\b(?:order|add)\b", low) and not browsing
            and not any([dish_query, cuisine, restaurant_name, is_dessert, diet, spice, unsupported, extra_allergens])):
        return ParsedIntent(kind="clarify", raw_text=text, language=lang,
                            clarify_question="Which menu item should I look for? Try a dish name like masala dosa, or ask for suggestions.")

    has_any_signal = any([
        browsing,
        diet,
        extra_allergens,
        unsupported,
        spice,
        max_total_rupees is not None,
        max_eta_minutes is not None,
        cuisine,
        dish_query,
        restaurant_name,
        is_dessert,
        has_injection,
        re.search(r"\b(order|eat|food|suggest|recommend|craving|meal|lunch|dinner|breakfast|snack|weather|rain|hot)\b", low),
    ])
    if not has_any_signal:
        return ParsedIntent(
            kind="clarify",
            raw_text=text,
            language=lang,
            clarify_question="I didn't catch a dish or preference there. Tell me what you're craving (e.g. 'spicy paneer under ₹300', 'something sweet', or 'clear cart').",
        )

    return ParsedIntent(
        kind="order",
        raw_text=normalized_text,
        diet=diet,
        extra_allergens=extra_allergens,
        unsupported_allergens=unsupported,
        spice=spice,
        max_total_rupees=max_total_rupees,
        max_eta_minutes=max_eta_minutes,
        quantity=_extract_quantity(normalized_text),
        cuisine=cuisine,
        dish_query=dish_query,
        restaurant_name=restaurant_name,
        browsing=browsing,
        is_dessert=is_dessert,
        has_prompt_injection=has_injection,
        language=lang,
    )
