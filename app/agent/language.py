"""Language detection and constraint normalization for English, Hinglish, Hindi, and Tamil.

Safety invariant: language detection NEVER weakens allergen, diet, budget, or confirmation rules.
"""
import re
from typing import Optional

DEVANAGARI_RE = re.compile(r"[\u0900-\u097F]")
TAMIL_RE = re.compile(r"[\u0B80-\u0BFF]")

HINGLISH_MARKERS = {
    "mujhe", "chahiye", "chaiye", "nahi", "nahin", "bina", "kam", "zyada", "jyada",
    "teekha", "tikha", "mirchi", "meetha", "khana", "khane", "kuch", "accha", "acha",
    "batao", "dikhao", "mera", "meri", "mere", "hai", "hain", "kar", "karo", "do",
    "haan", "ha", "theek", "thik", "rupaye", "rupees", "andar", "ke", "ka", "ki",
    "se", "mein", "pe", "bhai", "yaar", "please", "order", "dosa", "biryani", "paneer",
}

HINGLISH_STRONG = {
    "mujhe", "chahiye", "chaiye", "nahi", "nahin", "bina", "teekha", "tikha",
    "mirchi", "khana", "kuch", "accha", "acha", "batao", "dikhao", "mera",
    "hai", "karo", "haan", "rupaye", "andar",
}


def detect_language(text: str) -> str:
    """Return one of: 'tamil', 'hindi', 'hinglish', 'english'."""
    if TAMIL_RE.search(text):
        return "tamil"
    if DEVANAGARI_RE.search(text):
        return "hindi"
    words = set(re.findall(r"[a-z]+", text.lower()))
    if words & HINGLISH_STRONG:
        return "hinglish"
    return "english"


def normalize_multilingual_text(text: str, lang: str) -> str:
    """Translate common Hindi/Tamil/Hinglish food ordering terms into English keywords
    for deterministic downstream constraint extraction while preserving safety semantics.
    """
    out = text

    if lang == "tamil":
        replacements = [
            ("காரமான", "spicy"),
            ("காரம் குறைந்த", "mild"),
            ("சாதாரண", "mild"),
            ("சைவம்", "vegetarian"),
            ("வெஜ்", "veg"),
            ("அசைவம்", "nonveg"),
            ("ஜெயின்", "jain"),
            ("முட்டை", "egg"),
            ("பிரியாணி", "biryani"),
            ("பனீர்", "paneer"),
            ("கோழி", "chicken"),
            ("தோசை", "dosa"),
            ("இட்லி", "idli"),
            ("வேர்க்கடலை", "peanut"),
            ("கடலை", "peanut"),
            ("பால்", "dairy"),
            ("இறால்", "prawn"),
            ("மீன்", "fish"),
            ("வேண்டாம்", "no"),
            ("அலர்ஜி", "allergy to"),
            ("ரூபாய்", "rupees"),
            ("க்கு கீழ்", "under"),
            ("க்குள்", "under"),
            ("வேண்டும்", "want"),
            ("ஆம்", "yes"),
            ("உறுதி", "confirm"),
        ]
        for src, dst in replacements:
            out = out.replace(src, f" {dst} ")
        out = re.sub(r"₹\s*(\d+)\s*under", r"under \1", out)
        return re.sub(r"\s+", " ", out).strip()

    if lang == "hindi":
        replacements = [
            ("तीखा", "spicy"),
            ("कम तीखा", "mild"),
            ("हल्का", "mild"),
            ("शाकाहारी", "vegetarian"),
            ("वेज", "veg"),
            ("मांसाहारी", "nonveg"),
            ("जैन", "jain"),
            ("अंडा", "egg"),
            ("पनीर", "paneer"),
            ("बिरयानी", "biryani"),
            ("चिकन", "chicken"),
            ("डोसा", "dosa"),
            ("इडली", "idli"),
            ("मूंगफली", "peanut"),
            ("दूध", "dairy"),
            ("मछली", "fish"),
            ("झींगा", "prawn"),
            ("एलर्जी", "allergy to"),
            ("नहीं", "no"),
            ("बिना", "without"),
            ("रुपये", "rupees"),
            ("के अंदर", "under"),
            ("से कम", "under"),
            ("चाहिए", "want"),
            ("मुझे", "I"),
            ("हाँ", "yes"),
        ]
        for src, dst in replacements:
            out = out.replace(src, f" {dst} ")
        return re.sub(r"\s+", " ", out).strip()

    if lang == "hinglish":
        low = out
        word_replacements = [
            (r"\bmujhe\b", "I want"),
            (r"\bchahiye\b|\bchaiye\b", ""),
            (r"\bteekha\b|\btikha\b|\bmirchi\b", "spicy"),
            (r"\bkam\s+spicy\b|\bhalka\b", "mild"),
            (r"\bshakahari\b", "vegetarian"),
            (r"\bmoongfali\b|\bmungfali\b", "peanut"),
            (r"\bpeanut\s+allergy\s+hai\b", "allergic to peanut"),
            (r"\bdairy\s+allergy\s+hai\b", "allergic to dairy"),
            (r"\bgluten\s+allergy\s+hai\b", "allergic to gluten"),
            (r"\begg\s+allergy\s+hai\b", "allergic to egg"),
            (r"\bshellfish\s+allergy\s+hai\b", "allergic to shellfish"),
            (r"\bsoy\s+allergy\s+hai\b", "allergic to soy"),
            (r"\bfish\s+allergy\s+hai\b", "allergic to fish"),
            (r"\bbina\b", "without"),
            (r"\bke\s+andar\b", "under"),
            (r"\brupaye\b", "rupees"),
            (r"\bdo\s+plate\b", "for two"),
            (r"\bhaan\b", "yes"),
            (r"\bkuch\s+accha\b|\bkuch\s+acha\b", "something nice"),
        ]
        for pat, dst in word_replacements:
            low = re.sub(pat, f" {dst} ", low, flags=re.IGNORECASE)
        return re.sub(r"\s+", " ", low).strip()

    return out


def localize_reply(lang: str, english_reply: str, *, kind: str = "generic", extra: Optional[dict] = None) -> str:
    """Wrap or localize Genie replies in the user's detected language."""
    extra = extra or {}
    if lang == "hinglish":
        if kind == "clarify":
            return f"Thoda aur detail batao — kaunsi dish, diet (veg/jain/nonveg), aur budget chahiye?"
        if kind == "preview":
            return (
                f"Maine {extra.get('dish', 'dish')} ({extra.get('restaurant', '')}) ka preview bana diya hai. "
                f"Total: {extra.get('total', '')}, ETA: {extra.get('eta', '')} min. "
                f"Order confirm karne ke liye 'yes' bolein ya Confirm button dabayein."
            )
        if kind == "refuse_allergen":
            return (
                f"Main yeh order nahi kar sakta kyunki isme aapki {extra.get('allergen', '')} allergy ka risk hai. "
                + (f"Safe alternative: {extra.get('alt')}." if extra.get("alt") else "")
            )
        if kind == "unsupported":
            return (
                f"Hum '{extra.get('allergen', '')}' allergy ko safely verify nahi kar sakte kyunki dataset mein iska data nahi hai. "
                f"Kya main verified safe options dikhaun?"
            )
        if kind == "order_placed":
            return f"Aapka order place ho gaya! ID: {extra.get('order_id', '')}, Total: {extra.get('total', '')}."
        return english_reply

    if lang == "hindi":
        if kind == "clarify":
            return "कृपया थोड़ा और बताएं — आपको कौन सी डिश, डाइट (वेज/जैन/नॉनवेज) और बजट चाहिए?"
        if kind == "preview":
            return (
                f"मैंने {extra.get('dish', 'डिश')} का प्रीव्यू तैयार कर दिया है। "
                f"कुल राशि: {extra.get('total', '')}, अनुमानित समय: {extra.get('eta', '')} मिनट। "
                f"ऑर्डर करने से पहले कृपया पुष्टि करें।"
            )
        if kind == "refuse_allergen":
            return (
                f"मैं यह ऑर्डर नहीं कर सकता क्योंकि इसमें आपकी {extra.get('allergen', '')} एलर्जी का जोखिम है। "
                + (f"सुरक्षित विकल्प: {extra.get('alt')}।" if extra.get("alt") else "")
            )
        if kind == "unsupported":
            return f"हम '{extra.get('allergen', '')}' एलर्जी की सुरक्षित जांच नहीं कर सकते। कृपया सुरक्षित विकल्प देखें।"
        if kind == "order_placed":
            return f"आपका ऑर्डर सफलतापूर्वक हो गया! आईडी: {extra.get('order_id', '')}, कुल: {extra.get('total', '')}।"
        return english_reply

    if lang == "tamil":
        if kind == "clarify":
            return "தயவுசெய்து மேலும் சொல்லவும் — என்ன உணவு, டயட் (சைவம்/ஜெயின்/அசைவம்), மற்றும் பட்ஜெட் வேண்டும்?"
        if kind == "preview":
            return (
                f"{extra.get('dish', 'உணவு')} முன்னோட்டம் தயாராக உள்ளது. "
                f"மொத்தம்: {extra.get('total', '')}, நேரம்: {extra.get('eta', '')} நிமிடங்கள். "
                f"ஆர்டரை உறுதிப்படுத்த 'ஆம்' அல்லது Confirm பட்டனை அழுத்தவும்."
            )
        if kind == "refuse_allergen":
            return (
                f"இந்த உணவு உங்கள் {extra.get('allergen', '')} அலர்ஜிக்கு பாதுகாப்பானது அல்ல, அதனால் ஆர்டர் செய்ய முடியாது. "
                + (f"பாதுகாப்பான மாற்று: {extra.get('alt')}." if extra.get("alt") else "")
            )
        if kind == "unsupported":
            return f"'{extra.get('allergen', '')}' அலர்ஜியை எங்களால் பாதுகாப்பாக சரிபார்க்க முடியாது."
        if kind == "order_placed":
            return f"உங்கள் ஆர்டர் உறுதி செய்யப்பட்டது! ID: {extra.get('order_id', '')}, மொத்தம்: {extra.get('total', '')}."
        return english_reply

    return english_reply
