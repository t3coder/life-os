# The Indian dishes in dishes.json, and finding one by its name.
#
# Nothing here uses the internet or the AI. The numbers of the ingredients in the file are from USDA,
# and Python adds them up

import json
import re
from difflib import SequenceMatcher
from pathlib import Path

FILE = Path(__file__).parent / "dishes.json"
_file = json.loads(FILE.read_text(encoding="utf-8"))
INGREDIENTS = _file["ingredients"]
DISHES = _file["dishes"]


# The numbers of 100 g of a dish
def add_ingredients(dish):
    return {
        field: sum(INGREDIENTS[name][field] * grams / 100 for name, grams in dish["ingredients"].items())
        for field in ("calories", "protein_g", "carbs_g", "fat_g")
    }


# ---------- Names ----------

# Words that don't change which food it is
EXTRA_WORDS = {"a", "an", "the", "some", "of", "my", "plain", "cooked", "homemade", "home", "made", "fresh", "hot", "normal"}


# "Some fresh Idlis" to ["idli"]
def get_name_words(text):
    words = [word[:-1] if len(word) > 3 and word.endswith("s") else word for word in re.findall(r"[^\W\d_]+", text.lower())]
    return [word for word in words if word not in EXTRA_WORDS] or words


def is_alike(first, second):
    return SequenceMatcher(None, first, second).ratio()


# The same word, or a long word with a small typing mistake, like "panner".
# In a short word one letter makes another food ("dal" and "dahi"), so there it must be right
def is_same_word(first, second):
    if first == second:
        return True
    return min(len(first), len(second)) >= 5 and first[0] == second[0] and is_alike(first, second) >= 0.8


# 2: the same name. 1: the same name with a typing mistake. 0: another name
def compare(words, other_words):
    if "".join(words) == "".join(other_words):  # so "masaladosa" is right too
        return 2
    return int(len(words) == len(other_words) and all(map(is_same_word, words, other_words)))


# foods is a list of (names, food). Gives back the food that it surely is, or None
def find_sure(name, foods):
    words = get_name_words(name)
    if not words:
        return None
    levels = [(max(compare(words, get_name_words(other)) for other in names), food) for names, food in foods]
    right = [food for level, food in levels if level == 2]
    if right:
        return right[0] if len(right) == 1 else None

    # With a typing mistake there may be only one food that it can be. "podha" is close to "pedha", but
    # even closer to "poha", so then it isn't sure
    almost = [food for level, food in levels if level == 1]
    if len(almost) != 1 or find_alike(name, foods)[0]["food"] is not almost[0]:
        return None
    return almost[0]


# How much of the words is in the other name? 1 for each word that is the same, and a bit less if it is only alike
def count_alike(words, others):
    best = [max((is_alike(word, other) for other in others if word[0] == other[0]), default=0) for word in words]
    return [score if score >= 0.75 else 0 for score in best]


# The foods whose name looks like it, the best one first. Not sure enough to use without asking.
# "fits" is true if every word you typed is in that name, like "biryani" in "egg biryani"
def find_alike(name, foods):
    words = get_name_words(name)
    found = []
    for names, food in foods:
        best = (0, 0, False)
        for others in map(get_name_words, names):
            scores = count_alike(words, others)
            best = max(best, (sum(scores), is_alike(" ".join(words), " ".join(others)), all(scores)))
        if best[0] > 0:
            found.append({"food": food, "score": best[:2], "fits": best[2]})
    return sorted(found, key=lambda one: one["score"], reverse=True)


def get_names(dish):
    return [dish["name"], *dish["other_names"]]


DISH_LIST = [(get_names(dish), dish) for dish in DISHES]


# ---------- Amounts ----------

UNITS = {
    "g": r"g|gm|gms|gr|gram|grams|ml", "kg": r"kg|kgs|kilo|kilos|litres?|liters?|l",
    "piece": r"pieces?|pcs?|nos?|slices?", "katori": r"katoris?|katories|vatis?", "bowl": r"bowls?", "plate": r"plates?",
    "cup": r"cups?", "glass": r"glass(?:es)?", "spoon": r"(?:table)?spoons?|tbsp", "serving": r"servings?|portions?|helpings?",
}
UNIT = "|".join(f"(?P<{name}>{pattern})" for name, pattern in UNITS.items())
NUMBERS = {
    "a": 1, "an": 1, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9,
    "ten": 10, "half": 0.5, "half a": 0.5, "1/2": 0.5, "½": 0.5, "1/4": 0.25, "quarter": 0.25,
}
NUMBER = r"\d+/\d+|\d+(?:\.\d+)?|½|half an?|" + "|".join(name for name in NUMBERS if name.isalpha())
AMOUNT = rf"(?P<number>{NUMBER})(?:\s*(?:{UNIT})\b|(?=\s)|$)"
FIRST = re.compile(rf"^{AMOUNT}\s*(?:of\s+)?(?P<name>.+)$")  # "2 idli", "100g rice"
LAST = re.compile(rf"^(?P<name>.*[^\W\d_])[\s,:-]+(?=\d){AMOUNT}$")  # "rice 100g". Here it must be a real number

# For a dish that has no weight of its own for this
USUAL_WEIGHTS = {"katori": 150, "bowl": 250, "cup": 200, "glass": 250, "spoon": 15}


# "1 katori dal" to { name: "dal", amount: 1, unit: "katori", grams: None }. grams is only there if you typed a weight
def read_part(text):
    match = FIRST.match(text) or LAST.match(text)
    if not match:
        return {"name": text, "amount": None, "unit": "none", "grams": None}
    number = match["number"]
    amount = NUMBERS.get(number) or NUMBERS.get(number.removesuffix(" an")) or 0
    if not amount:
        top, _, bottom = number.partition("/")
        amount = float(top) / float(bottom) if bottom and float(bottom) else float(top)
    unit = next((name for name in UNITS if match[name]), "none")
    if unit == "kg":
        amount, unit = amount * 1000, "g"
    return {"name": match["name"].strip(), "amount": amount, "unit": unit, "grams": amount if unit == "g" else None}


# "2 idli and 1 katori sambar" to a list with both foods
def read_text(text):
    parts = re.split(r"\s*(?:[,;+&\n]|\band\b)\s*", text.lower().strip(" ."))
    return [read_part(part) for part in parts if part]


# How many grams is it? weights is like { "plate": 150, "piece": 20 }, and the first one is a normal serving
def weigh(food, weights):
    if food["unit"] == "g":
        return food["grams"] if food["grams"] else food["amount"]
    serving = next(iter(weights.values()))
    if food["amount"] is None and food["unit"] == "none":
        return serving
    if food["unit"] in ("piece", "none"):
        one = weights.get("piece", serving)
    else:
        one = weights.get(food["unit"]) or USUAL_WEIGHTS.get(food["unit"]) or serving
    return one * (food["amount"] or 1)
