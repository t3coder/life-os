# Shows the numbers of every dish in dishes.json, and checks them. Run it in the backend folder, with the venv on:
#
#   python check_dishes.py            prints the table
#   python check_dishes.py --update   first gets the numbers of the ingredients from USDA again

import json
import os
import re
import sys

import httpx

from dishes import DISHES, FILE, add_ingredients

USDA_FOODS_URL = "https://api.nal.usda.gov/fdc/v1/foods"
MOST_WRONG = 0.10

# The numbers that USDA uses for each nutrient. Some foods have their calories under 957 or 958
CALORIES = ["208", "958", "957"]
OTHERS = {"protein_g": "203", "carbs_g": "205", "fat_g": "204"}


# Protein and carbs have 4 calories in a gram, and fat has 9. How far is that from the calories? 0.05 is 5%
def get_difference(numbers):
    from_parts = numbers["protein_g"] * 4 + numbers["carbs_g"] * 4 + numbers["fat_g"] * 9
    return abs(from_parts - numbers["calories"]) / numbers["calories"]


def get_failed(dishes=DISHES):
    return [dish["name"] for dish in dishes if get_difference(add_ingredients(dish)) > MOST_WRONG]


# Puts the USDA name and numbers of every ingredient in dishes.json
def update():
    from dotenv import load_dotenv

    load_dotenv(FILE.parent / ".env")
    text = FILE.read_text(encoding="utf-8")
    ingredients = json.loads(text)["ingredients"]
    ids = [ingredient["usda_id"] for ingredient in ingredients.values()]
    foods = {}
    for start in range(0, len(ids), 20):  # USDA gives at most 20 at a time
        response = httpx.post(
            USDA_FOODS_URL, headers={"X-Api-Key": os.environ["USDA_API_KEY"]}, timeout=30,
            json={"fdcIds": ids[start:start + 20], "format": "abridged"},
        )
        response.raise_for_status()
        foods |= {food["fdcId"]: food for food in response.json()}

    lines = []
    for name, ingredient in ingredients.items():
        food = foods[ingredient["usda_id"]]
        nutrients = {n["number"]: n.get("amount") for n in food["foodNutrients"]}
        line = {
            "usda_id": food["fdcId"],
            "usda_name": food["description"],
            "calories": next((nutrients[n] for n in CALORIES if nutrients.get(n) is not None), 0),
            **{field: nutrients.get(number) or 0 for field, number in OTHERS.items()},
        }
        lines.append(f"    {json.dumps(name)}: {json.dumps(line)}")
    block = '  "ingredients": {\n' + ",\n".join(lines) + "\n  }"
    text = re.sub(r'  "ingredients": \{\n.*?\n  \}', lambda _: block, text, count=1, flags=re.DOTALL)
    json.loads(text)  # stops here if it isn't right
    FILE.write_text(text, encoding="utf-8", newline="\n")
    print(f"Updated {len(lines)} ingredients from USDA. Run this again without --update to see the table")


def print_table():
    print(f"{'Dish':<22}{'One serving':<20}{'Cal':>5}{'Protein':>9}   100 g:{'Cal':>5}{'Protein':>9}{'Carbs':>7}{'Fat':>6}{'Off by':>8}")
    for dish in DISHES:
        numbers = add_ingredients(dish)
        unit, grams = next(iter(dish["weights"].items()))
        print(
            f"{dish['name']:<22}{f'1 {unit}, {grams} g':<20}{numbers['calories'] * grams / 100:>5.0f}"
            f"{numbers['protein_g'] * grams / 100:>8.1f}g         {numbers['calories']:>5.0f}{numbers['protein_g']:>8.1f}g"
            f"{numbers['carbs_g']:>6.1f}g{numbers['fat_g']:>5.1f}g{get_difference(numbers):>8.0%}"
        )
    failed = get_failed()
    print(f"\n{len(DISHES)} dishes. More than 10% off: {', '.join(failed) or 'none'}")


if __name__ == "__main__":
    update() if "--update" in sys.argv else print_table()
