export const CUISINE_IMAGES: Record<string, string> = {
  "south indian": "/images/hero-feast.jpg",
  "north indian": "/images/hero-feast.jpg",
  chinese: "/images/chinese.jpg",
  biryani: "/images/hero-feast.jpg",
  "street food": "/images/street-food.jpg",
  healthy: "/images/healthy.jpg",
  desserts: "/images/desserts.jpg",
  seafood: "/images/seafood.jpg",
};

export const HERO_IMAGES = [
  { src: "/images/hero-feast.jpg", label: "Signature Indian Feast" },
  { src: "/images/street-food.jpg", label: "Vibrant Street Chaat" },
  { src: "/images/chinese.jpg", label: "Wok-Tossed Noodles & Manchurian" },
  { src: "/images/seafood.jpg", label: "Coastal Grilled Seafood" },
  { src: "/images/desserts.jpg", label: "Warm Saffron Gulab Jamun" },
];

export function getCuisineImage(cuisine?: string | null): string {
  if (!cuisine) return "/images/hero-feast.jpg";
  const key = cuisine.trim().toLowerCase();
  for (const [k, src] of Object.entries(CUISINE_IMAGES)) {
    if (key.includes(k)) return src;
  }
  return "/images/hero-feast.jpg";
}

export function getDishImage(dishName?: string | null, cuisine?: string | null): string {
  const name = (dishName || "").toLowerCase();
  if (/(noodle|manchurian|fried rice|momos|hakka|schezwan|spring roll|chilli)/.test(name)) {
    return "/images/chinese.jpg";
  }
  if (/(chaat|pani puri|bhel|pav bhaji|vada pav|samosa|kachori|sev puri|dahi puri|tikki)/.test(name)) {
    return "/images/street-food.jpg";
  }
  if (/(gulab|jalebi|kheer|halwa|brownie|cake|ice cream|kulfi|rasmalai|payasam|sweet|dessert|pudding)/.test(name)) {
    return "/images/desserts.jpg";
  }
  if (/(prawn|shrimp|fish|crab|squid|coastal|seafood|lobster)/.test(name)) {
    return "/images/seafood.jpg";
  }
  if (/(salad|bowl|quinoa|sprout|smoothie|khichdi|oat|healthy|millet)/.test(name)) {
    return "/images/healthy.jpg";
  }
  return getCuisineImage(cuisine);
}
