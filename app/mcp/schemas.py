"""MCP structured result contracts. Prices are integer paise."""
def obj(**fields):
    return {"type": "object", "properties": fields, "required": list(fields)}


def array(schema):
    return {"type": "array", "items": schema}


text = {"type": "string"}
integer = {"type": "integer"}
boolean = {"type": "boolean"}
bill = obj(subtotal_paise=integer, tax_paise=integer, delivery_paise=integer, total_paise=integer)
restaurant = obj(id=text, name=text, city=text, cuisine=text, rating={"type": "number"},
                 price_band=integer, is_open=boolean)
dish = obj(id=text, name=text, restaurant_id=text, veg_type=text, jain_friendly=boolean,
           price_paise=integer, allergens=array(text), allergens_known=boolean, spice_level=integer,
           prep_minutes=integer, eta_minutes=integer, restaurant=restaurant)
items = array(obj(dish_id=text, name=text, quantity=integer, unit_price_paise=integer))
cart = obj(cart_id=text, version=integer, items=items, restaurant_id={"type": ["string", "null"]},
           bill={"anyOf": [bill, {"type": "null"}]})
order = obj(order_id=text, restaurant_id=text, items=items, status=text, bill=bill, eta_minutes=integer)
OUTPUTS = {
    "search_restaurants": obj(restaurants=array(restaurant)),
    "get_menu": obj(dishes=array(dish)),
    "view_cart": cart, "add_to_cart": cart,
    "preview_order": obj(confirmation_id=text, expires_at=text, items=items, bill=bill,
                         requires_high_value_ack=boolean, eta_minutes=integer),
    "place_order": order, "cancel_order": order,
    "track_order": {"type": "object", "oneOf": [order, obj(orders=array(order))]},
}
