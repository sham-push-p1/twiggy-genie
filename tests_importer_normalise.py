import pytest
from app.importer.normalise import normalise_allergen, UnknownAllergen


@pytest.mark.parametrize("raw,expected", [
    ("peanuts", "peanut"), ("Peanut", "peanut"), ("tree nuts", "tree_nut"),
    ("dairy", "dairy"), ("eggs", "egg"),
])
def test_aliases(raw, expected):
    assert normalise_allergen(raw) == expected


def test_unknown_rejected():
    with pytest.raises(UnknownAllergen):
        normalise_allergen("fish")
