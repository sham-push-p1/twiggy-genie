"""Allergen alias normalisation. Canonical names match the dataset's allergen vocabulary."""

CANONICAL_ALLERGENS = {"dairy", "gluten", "soy", "peanut", "tree_nut", "egg", "shellfish"}

ALIASES = {
    "peanuts": "peanut",
    "groundnut": "peanut",
    "groundnuts": "peanut",
    "tree nut": "tree_nut",
    "tree nuts": "tree_nut",
    "tree_nuts": "tree_nut",
    "treenut": "tree_nut",
    "eggs": "egg",
    "milk": "dairy",
    "wheat": "gluten",
    "soya": "soy",
    "soybean": "soy",
    "prawn": "shellfish",
    "prawns": "shellfish",
    "crustacean": "shellfish",
}


class UnknownAllergen(ValueError):
    pass


def normalise_allergen(raw: str) -> str:
    key = raw.strip().lower()
    if key in CANONICAL_ALLERGENS:
        return key
    if key in ALIASES:
        return ALIASES[key]
    raise UnknownAllergen(f"unknown allergen: {raw!r}")
