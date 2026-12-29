# Turns a text like "100g rice and 2 idli" into calories and protein.
#
#   1. Python splits the text. If it can't, Groq (an AI) reads it: which foods are in it, and how much
#   2. Every food is looked for in your own saved foods first, then in dishes.json (Indian dishes),
#      and then in USDA (the food database of the US government)
#   3. Python multiplies the numbers by the grams and adds everything up
#
# If it isn't sure which food you mean, it doesn't guess. It gives back three choices

import json
import logging
import os
import re

import httpx
from sqlalchemy import func

from dishes import DISH_LIST, add_ingredients, find_alike, find_sure, get_name_words, read_text, weigh
from models import MyFood

GROQ_URL = "https://api.groq.com/openai/v1/chat/completions"
GROQ_MODEL = "openai/gpt-oss-120b"
USDA_URL = "https://api.nal.usda.gov/fdc/v1/foods/search"

# The numbers USDA uses for each nutrient. Some foods have their calories under 2047 or 2048
PROTEIN_ID = 1003
CALORIE_IDS = [1008, 2048, 2047]

# These messages show up in the backend window. They never contain a key
log = logging.getLogger("uvicorn.error")

# How to describe a food. The assistant (assistant.py) uses the same rules
FOOD_RULES = """- name: only the food, the way the person calls it, without the amount. Correct typing mistakes ("panner" is
  "paneer"). Keep Indian names, like "poha" or "curd rice". Say how it was prepared only if the person does
- amount and unit: what the person said, so "2 idli" is 2 and "piece", "1 katori dal" is 1 and "katori", and "100g rice"
  is 100 and "g" (also use "g" for kilos, pounds and ml, and count them in grams). null and "none" if they said nothing
- grams: the weight that was eaten. Use the amount in the text. Without one, guess a normal portion
- usda_search: 1 to 4 words to find it in the USDA food database. Start with the main food, then the kind and
  how it was cooked, like "rice white cooked", "egg whole boiled", "chicken breast grilled", "milk whole". USDA only
  knows plain English and no brands, so for "maggi" it is "noodles instant cooked", and for "undhiyu" "vegetable curry"
Someone weighs food the way they eat it, so rice, pasta, dal and meat are cooked unless the text says raw or dry.
The person lives in India, so use Indian portions. Keep a dish as one food, like "dosa" or "chicken curry"."""

INSTRUCTIONS = f"""You read what someone ate and list each food.
{FOOD_RULES}
If the text has no food in it, give back an empty list."""

FOOD_FIELDS = {
    "name": {"type": "string"},
    "amount": {"type": ["number", "null"]},
    "unit": {"type": "string", "enum": ["g", "piece", "katori", "bowl", "plate", "cup", "glass", "spoon", "serving", "none"]},
    "grams": {"type": "number"},
    "usda_search": {"type": "string"},
}

# Tells Groq exactly what the answer must look like, so we can always read it
ANSWER_SHAPE = {
    "type": "object",
    "properties": {
        "foods": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": FOOD_FIELDS,
                "required": list(FOOD_FIELDS),
                "additionalProperties": False,
            },
        }
    },
    "required": ["foods"],
    "additionalProperties": False,
}


# Something went wrong, with a message that the page can show
class LookupFailed(Exception):
    pass


# It could be more than one food. choices is a list of names
class NotSure(Exception):
    def __init__(self, name, choices):
        super().__init__(name)
        self.name = name
        self.choices = choices


MOST_CHOICES = 3


# ---------- One food with its numbers ----------

# per_gram is for 1 g of the food. source is "mine", "dishes" or "usda"
def make_item(name, grams, calories_per_gram, protein_per_gram, source, usda_name=None):
    return {
        "name": name,
        "grams": round(grams),
        "calories": round(calories_per_gram * grams),
        "protein_g": None if protein_per_gram is None else round(protein_per_gram * grams, 1),
        "source": source,
        "usda_name": usda_name,
        "calories_per_gram": calories_per_gram,
        "protein_per_gram": protein_per_gram,
        "choices": [],
    }


# There is a number for each food, or a list of choices, but never both
def ask_which(name, choices):
    return {"name": name, "grams": None, "calories": None, "protein_g": None, "source": None, "usda_name": None,
            "calories_per_gram": None, "protein_per_gram": None, "choices": choices[:MOST_CHOICES]}


# ---------- Your own foods and dishes.json ----------

def get_my_foods(db):
    return db.query(MyFood).order_by(MyFood.name).all()


def use_dish(dish, food):
    numbers = add_ingredients(dish)
    grams = weigh(food, dish["weights"])
    return make_item(dish["name"], grams, numbers["calories"] / 100, numbers["protein_g"] / 100, "dishes")


def use_my_food(mine, food):
    dish = find_sure(mine.name, DISH_LIST)
    if mine.grams:
        grams = weigh(food, dish["weights"] if dish else {"serving": mine.grams})
        protein = None if mine.protein_g is None else mine.protein_g / mine.grams
        return make_item(mine.name, grams, mine.calories / mine.grams, protein, "mine")
    if food["unit"] == "g":
        return None  # you never said how much one serving weighs, so this can't be worked out
    count = food["amount"] or 1
    item = make_item(mine.name, 0, 0, None, "mine")
    protein = None if mine.protein_g is None else round(mine.protein_g * count, 1)
    return {**item, "grams": None, "calories": round(mine.calories * count), "protein_g": protein}


# Looks in your own foods and then in the dishes. Gives back the food, or choices, or None if there is nothing like it
def find_at_home(food, db):
    my_foods = get_my_foods(db)
    my_list = [([mine.name], mine) for mine in my_foods]
    mine = find_sure(food["name"], my_list)
    dish = find_sure(food["name"], DISH_LIST)
    if mine is None and dish is not None:
        mine = find_sure(dish["name"], my_list)  # you typed "pohe", and "Poha" is in your foods
    if mine is not None:
        item = use_my_food(mine, food)
        if item is not None:
            return item
    if dish is not None:
        return use_dish(dish, food)

    # Not sure. "biryani" fits three dishes, so those are the choices
    alike = [one for one in find_alike(food["name"], DISH_LIST) if one["fits"]]
    return ask_which(food["name"], [use_dish(one["food"], food) for one in alike]) if alike else None


# ---------- Reading the text with Groq, if Python can't ----------


def read_foods(client, text):
    key = os.getenv("GROQ_API_KEY")
    if not key:
        raise LookupFailed("GROQ_API_KEY is missing. Add it to backend/.env and restart the backend")

    try:
        response = client.post(
            GROQ_URL,
            headers={"Authorization": f"Bearer {key}"},
            json={
                "model": GROQ_MODEL,
                "temperature": 0,
                "reasoning_effort": "low",
                "messages": [
                    {"role": "system", "content": INSTRUCTIONS},
                    {"role": "user", "content": text},
                ],
                "response_format": {
                    "type": "json_schema",
                    "json_schema": {"name": "foods", "strict": True, "schema": ANSWER_SHAPE},
                },
            },
        )
        response.raise_for_status()
        return json.loads(response.json()["choices"][0]["message"]["content"])["foods"][:10]
    except httpx.HTTPStatusError as error:
        status = error.response.status_code
        log.warning("Food lookup: Groq answered with error %s", status)
        if status == 429:
            raise LookupFailed("Too many lookups at once. Wait a minute and try again")
        raise LookupFailed(f"Groq said no (error {status}). Check GROQ_API_KEY")
    except httpx.HTTPError as error:
        log.warning("Food lookup: could not reach Groq (%s)", type(error).__name__)
        raise LookupFailed("Could not reach Groq. Check your internet")
    except (KeyError, TypeError, ValueError):
        log.warning("Food lookup: could not read the answer from Groq")
        raise LookupFailed("Groq gave a strange answer. Try again")


# ---------- USDA ----------

# "Eggs, whole, boiled" -> {"egg", "whole", "boiled"}
def get_words(text):
    return {word.removesuffix("s") for word in re.findall(r"[a-z]+", text.lower())}


# Parts of a USDA name that don't say what the food is: things that are NOT in it, like "without sauce"
# or "no added fat", and other names in brackets
SKIP = re.compile(r"\([^)]*\)|\bskin not eaten\b|\b(without|no|not|ns as to) [^,]*", re.IGNORECASE)


# USDA also finds foods that only look a bit alike, like rice crackers for "rice white cooked".
# So count the words: every word that fits is good, and every extra word is a little bad
def count_fit(wanted, description):
    found = get_words(description)
    return len(wanted & found) * 3 - len(found - wanted)


# All the foods that USDA finds, the best one first. The numbers are for 100 g
def search_usda(client, search):
    key = os.getenv("USDA_API_KEY")
    if not key:
        raise LookupFailed("USDA_API_KEY is missing. Add it to backend/.env and restart the backend")

    try:
        response = client.post(
            USDA_URL,
            headers={"X-Api-Key": key},
            json={
                "query": search,
                "dataType": ["Foundation", "SR Legacy", "Survey (FNDDS)"],
                "pageSize": 50,
            },
        )
        response.raise_for_status()
        matches = response.json().get("foods", [])
    except httpx.HTTPStatusError as error:
        status = error.response.status_code
        log.warning("Food lookup: USDA answered with error %s", status)
        if status == 429:
            raise LookupFailed("Too many lookups at once. Try again later")
        raise LookupFailed(f"USDA said no (error {status}). Check USDA_API_KEY")
    except (httpx.HTTPError, ValueError) as error:
        log.warning("Food lookup: could not reach USDA (%s)", type(error).__name__)
        raise LookupFailed("Could not reach USDA. Check your internet")

    main_food = get_words(search.split()[0]) if search.split() else set()
    wanted = get_words(search)
    found = {}
    for match in matches:
        nutrients = {n.get("nutrientId"): n.get("value") for n in match.get("foodNutrients", [])}
        calories = next((nutrients[i] for i in CALORIE_IDS if nutrients.get(i) is not None), None)
        protein = nutrients.get(PROTEIN_ID)
        description = match.get("description", "")
        food = SKIP.sub("", description)
        if calories is None or protein is None or not main_food <= get_words(food):
            continue  # numbers are missing, or it is a different food
        found.setdefault(description, {
            "fit": count_fit(wanted, food), "description": description, "calories": calories, "protein": protein,
        })
    return sorted(found.values(), key=lambda one: one["fit"], reverse=True)


# Words about how it was prepared. They may be missing in the USDA name
PREPARED = get_words("""raw boiled cooked fried roasted grilled baked steamed fresh plain whole white large medium small sliced
    chopped hot cold with and in of dry dried unsalted salted""")


# Every word that says what the food is must be in the USDA name. So "poha" is never "rice noodles"
def is_surely(name, usda):
    words = get_words(" ".join(get_name_words(name))) - PREPARED
    return bool(words) and words <= get_words(usda["description"])


# ---------- All the steps together ----------

def use_usda(usda, food, name=None):
    return make_item(name or usda["description"], food["grams"], usda["calories"] / 100, usda["protein"] / 100, "usda", usda["description"])


# food is what Groq read. Gives back the food with its numbers, or with choices
def find_food(client, food, db):
    at_home = find_at_home(food, db)
    if at_home is not None:
        return at_home

    in_usda = search_usda(client, food["usda_search"])
    if in_usda and is_surely(food["name"], in_usda[0]):
        return use_usda(in_usda[0], food, food["name"])
    alike = [use_dish(one["food"], food) for one in find_alike(food["name"], DISH_LIST)[:MOST_CHOICES - 1]]
    choices = alike + [use_usda(usda, food) for usda in in_usda]
    if not choices:
        raise LookupFailed(f"I don't know {food['name']}")
    return ask_which(food["name"], choices)


# For the Food page. calories is None as long as there is a food that you must choose
def look_up_food(text, db):
    foods = read_text(text)
    items = [find_at_home(food, db) for food in foods]
    if not items or None in items:
        with httpx.Client(timeout=15) as client:
            read = read_foods(client, text)
            if not read:
                raise LookupFailed("No food found in that text")
            items = [find_food(client, food, db) for food in read]

    # Under which name can you save your own numbers? Only if the text is one food
    save_as = None
    if len(items) == 1 and len(foods) == 1:
        dish = find_sure(foods[0]["name"], DISH_LIST)
        save_as = dish["name"] if dish else foods[0]["name"]
    return {**add_up(items), "items": items, "save_as": save_as}


def add_up(items):
    if any(item["choices"] for item in items):
        return {"calories": None, "protein_g": None}
    return {
        "calories": sum(item["calories"] for item in items),
        "protein_g": round(sum(item["protein_g"] or 0 for item in items), 1),
    }


# For the AI chat, where Groq has read the foods already.
# answer is what you said, if the chat just asked you which food it was
def add_up_foods(foods, db, answer=None):
    if not foods:
        raise LookupFailed("No food found in that text")
    items = []
    with httpx.Client(timeout=15) as client:
        for food in foods:
            item = find_food(client, food, db)
            if item["choices"]:
                item = pick_choice(item, answer)
            items.append(item)
    return {**add_up(items), "items": items}


def pick_choice(item, answer):
    words = set(get_name_words(answer or ""))
    for choice in item["choices"]:
        if words and words <= set(get_name_words(choice["name"])):
            return choice
    raise NotSure(item["name"], [choice["name"] for choice in item["choices"]])


# ---------- Saving your own numbers ----------

# text can have an amount in it, like "100g sattu". The numbers are for all of it
def save_my_food(text, grams, calories, protein, db):
    foods = read_text(text)
    food = foods[0] if len(foods) == 1 else {"name": text.strip(), "amount": None, "unit": "none", "grams": None}
    if grams is None and food["grams"]:
        grams = food["grams"]
    elif grams is None and food["amount"]:  # "2 pancakes": save the numbers of one
        calories, protein = calories / food["amount"], None if protein is None else protein / food["amount"]

    name = food["name"].strip()
    mine = db.query(MyFood).filter(func.lower(MyFood.name) == name.lower()).first()
    if mine is None:
        mine = MyFood(name=name[:1].upper() + name[1:])
        db.add(mine)
    mine.grams, mine.calories = grams, round(calories)
    mine.protein_g = None if protein is None else round(protein, 1)
    db.commit()
    db.refresh(mine)
    return mine
