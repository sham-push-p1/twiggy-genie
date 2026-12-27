export const CUISINE_IMAGES: Record<string, string> = {
  "south indian": "/images/menu/south-indian-breakfast-feast.jpg",
  "north indian": "/images/menu/north-indian-feast.jpg",
  chinese: "/images/chinese.jpg",
  biryani: "/images/menu/hyderabadi-chicken-biryani.jpg",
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

const menuPhotos = new Set([
  "aloo-paratha",
  "bhel-puri",
  "butter-chicken",
  "chettinad-chicken",
  "chicken-kathi-roll",
  "chilli-paneer",
  "chocolate-brownie",
  "chole-bhature",
  "crab-masala",
  "dabeli",
  "dal-makhani",
  "egg-biryani",
  "egg-fried-rice",
  "fish-fry",
  "fruit-custard",
  "grilled-chicken-bowl",
  "gulab-jamun",
  "hyderabadi-chicken-biryani",
  "idli-sambar",
  "jeera-rice",
  "kadai-paneer",
  "kung-pao-chicken",
  "lemon-rice",
  "masala-dosa",
  "medu-vada",
  "millet-khichdi",
  "mutton-biryani",
  "mysore-masala-dosa",
  "north-indian-feast",
  "paneer-biryani",
  "paneer-butter-masala",
  "paneer-tikka-salad",
  "pani-puri",
  "pav-bhaji",
  "peanut-chikki",
  "prawn-curry",
  "quinoa-salad",
  "rasmalai",
  "rava-upma",
  "rogan-josh",
  "schezwan-fried-rice",
  "south-indian-breakfast-feast",
  "sprouts-chaat",
  "vada-pav",
  "veg-dum-biryani",
  "veg-hakka-noodles",
  "veg-manchurian",
  "veg-thali",
]);

export function getDishImage(dishName?: string | null, cuisine?: string | null): string {
  const name = (dishName || "").toLowerCase();
  const slug = name.split("(")[0].trim().replace(/\s+/g, "-");
  if (menuPhotos.has(slug)) return `/images/menu/${slug}.jpg`;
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
