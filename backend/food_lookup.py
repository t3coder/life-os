# Turns a text like "100g rice and 2 eggs" into calories and protein.
#
#   1. Groq (an AI) only reads the text: which foods are in it, and how many grams
#   2. USDA (the food database of the US government) gives the real numbers for 100 g of each food
#   3. Python multiplies them by the grams and adds everything up

import json
import logging
import os
import re

import httpx

GROQ_URL = "https://api.groq.com/openai/v1/chat/completions"
GROQ_MODEL = "openai/gpt-oss-120b"
USDA_URL = "https://api.nal.usda.gov/fdc/v1/foods/search"

# The numbers USDA uses for each nutrient. Some foods have their calories under 2047 or 2048
PROTEIN_ID = 1003
CALORIE_IDS = [1008, 2048, 2047]

# These messages show up in the backend window. They never contain a key
log = logging.getLogger("uvicorn.error")

INSTRUCTIONS = """You read what someone ate and list each food.
- name: short and clear, with how it was prepared, like "cooked white rice"
- usda_search: 1 to 4 words to find it in the USDA food database. Start with the main food, then the kind and
  how it was cooked, like "rice white cooked", "egg whole boiled", "chicken breast grilled", "milk whole".
  Milk and curd are from whole milk ("yogurt whole milk plain") unless the text says something else
- grams: the weight that was eaten. Use the amount in the text. Without one, guess a normal portion
Someone weighs food the way they eat it, so rice, pasta, dal and meat are cooked unless the text says raw or dry.
The person lives in India, so use Indian portions. Keep a dish as one food, like "dosa" or "chicken curry".
If the text has no food in it, give back an empty list."""

FOOD_FIELDS = {
    "name": {"type": "string"},
    "usda_search": {"type": "string"},
    "grams": {"type": "number"},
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


# Step 1: which foods are in the text, and how many grams?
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


# Step 2: the real numbers for 100 g. None if USDA doesn't know the food
def find_in_usda(client, search):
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
    best = None
    for match in matches:
        nutrients = {n.get("nutrientId"): n.get("value") for n in match.get("foodNutrients", [])}
        calories = next((nutrients[i] for i in CALORIE_IDS if nutrients.get(i) is not None), None)
        protein = nutrients.get(PROTEIN_ID)
        description = match.get("description", "")
        food = SKIP.sub("", description)
        if calories is None or protein is None or not main_food <= get_words(food):
            continue  # numbers are missing, or it is a different food

        fit = count_fit(wanted, food)
        if best is None or fit > best["fit"]:
            best = {"fit": fit, "description": description, "calories": calories, "protein": protein}
    return best


# All the steps together
def look_up_food(text):
    with httpx.Client(timeout=15) as client:
        foods = read_foods(client, text)
        if not foods:
            raise LookupFailed("No food found in that text")

        items = []
        for food in foods:
            usda = find_in_usda(client, food["usda_search"])
            if usda is None:
                raise LookupFailed(f"USDA doesn't know {food['name']}")

            # Step 3: USDA's numbers are for 100 g
            portion = food["grams"] / 100
            items.append({
                "name": food["name"],
                "grams": round(food["grams"]),
                "calories": round(usda["calories"] * portion),
                "protein_g": round(usda["protein"] * portion, 1),
                "usda_name": usda["description"],
            })

    return {
        "calories": sum(item["calories"] for item in items),
        "protein_g": round(sum(item["protein_g"] for item in items), 1),
        "items": items,
    }
