# Tests for the food lookup. Run them in the backend folder, with the venv on:
#
#   python -m unittest
#
# Groq, USDA and the database are all pretend here, so nothing real is used or saved

import json
from unittest.mock import patch

import httpx
from sqlalchemy.orm import Session

from test_assistant import TODAY, AssistantTest, PretendApp, RealClient  # first, because it switches to the pretend database
from check_dishes import get_failed
from dishes import DISH_LIST, DISHES, INGREDIENTS, find_sure, get_names
from models import Meal


def make_usda_food(name, calories, protein):
    nutrients = [{"nutrientId": 1008, "value": calories}, {"nutrientId": 1003, "value": protein}]
    return {"description": name, "foodNutrients": nutrients}


class PretendInternet(PretendApp):
    # Sends a text to /food-lookup. foods is what the pretend Groq reads in it, and usda what USDA finds.
    # Without them, using the internet is a mistake
    def look_up(self, text, foods=None, usda=()):
        self.asked = []

        def answer(request):
            self.asked.append(request.url.host)
            if "groq.com" in request.url.host:
                self.assertIsNotNone(foods, f"Groq isn't needed for {text}")
                return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps({"foods": foods})}}]})
            return httpx.Response(200, json={"foods": list(usda)})

        with patch("httpx.Client", lambda **options: RealClient(transport=httpx.MockTransport(answer), **options)):
            return self.client.post("/food-lookup", json={"text": text})

    # "Poha, 150 g" for each food
    def names(self, text, **more):
        answer = self.look_up(text, **more).json()
        return [f"{item['name']}, {item['grams']} g" for item in answer["items"]]


def read(name, search, grams=100, amount=None, unit="none"):
    return {"name": name, "amount": amount, "unit": unit, "grams": grams, "usda_search": search}


class FoodTest(PretendInternet):
    def test_poha_is_poha(self):
        answer = self.look_up("poha").json()
        self.assertEqual((answer["calories"], answer["protein_g"], answer["save_as"]), (248, 4.5, "Poha"))
        item = answer["items"][0]
        self.assertEqual((item["name"], item["grams"], item["source"], item["choices"]), ("Poha", 150, "dishes", []))

    def test_typing_mistakes(self):
        self.assertEqual(self.names("panner"), ["Paneer, 100 g"])
        self.assertEqual(self.names("200g panner buttr masala"), ["Paneer butter masala, 200 g"])
        self.assertEqual(self.names("masaladosa"), ["Masala dosa, 180 g"])

    def test_amounts(self):
        for text, foods in {
            "2 idli": ["Idli, 80 g"], "two idlis": ["Idli, 80 g"], "1 katori dal": ["Dal, 150 g"],
            "100g rice": ["Plain rice, 100 g"], "rice 100 gm": ["Plain rice, 100 g"], "0.5 kg curd": ["Curd, 500 g"],
            "half plate chicken biryani": ["Chicken biryani, 125 g"], "1 chapati": ["Chapati, 40 g"],
            "2 roti and 1 bowl of rajma": ["Chapati, 80 g", "Rajma, 250 g"],
        }.items():
            self.assertEqual(self.names(text), foods, text)
        self.assertEqual(self.look_up("100g rice").json()["calories"], 131)
        self.assertEqual(self.look_up("2 idli").json()["calories"], 97)

    def test_not_sure_gives_choices(self):
        answer = self.look_up("biryani").json()
        self.assertEqual((answer["calories"], answer["protein_g"]), (None, None))
        choices = answer["items"][0]["choices"]
        self.assertEqual({choice["name"] for choice in choices}, {"Veg biryani", "Chicken biryani", "Egg biryani"})
        self.assertTrue(all(choice["calories"] and choice["grams"] == 250 for choice in choices))

        self.assertEqual(self.look_up("chair").json()["items"][0]["choices"][0]["name"], "Chai")  # it asks

        # "podha" is one letter from "poha" and from "pedha", so it may not pick one
        names = [choice["name"] for choice in self.look_up("podha").json()["items"][0]["choices"]]
        self.assertEqual(names[0], "Poha")

    def test_usda_for_other_foods(self):
        usda = [make_usda_food("Banana chips", 519, 2.3), make_usda_food("Banana, raw", 97, 0.74)]
        answer = self.look_up("1 banana", [read("banana", "banana raw", 118, 1, "piece")], usda).json()
        self.assertEqual((answer["calories"], answer["items"][0]["usda_name"]), (114, "Banana, raw"))

    def test_a_weak_match_is_not_used(self):
        usda = [make_usda_food("Rice noodles, cooked", 108, 1.8), make_usda_food("Rice crackers", 416, 7.3)]
        answer = self.look_up("pohaa jhatka", [read("jhatka", "rice noodles")], usda).json()
        self.assertIsNone(answer["calories"])
        self.assertEqual(answer["items"][0]["choices"][0]["name"], "Rice noodles, cooked")

    def test_a_food_that_does_not_exist(self):
        answer = self.look_up("zzqx", [read("zzqx", "zzqx")])
        self.assertEqual((answer.status_code, answer.json()["detail"]), (502, "I don't know zzqx"))
        self.assertEqual(self.look_up("my homework", []).json()["detail"], "No food found in that text")

    # ---------- Your own numbers ----------

    def save(self, name, grams, calories, protein=None):
        answer = self.client.post("/my-foods", json={"name": name, "grams": grams, "calories": calories, "protein_g": protein})
        self.assertEqual(answer.status_code, 201, answer.text)
        return answer.json()

    def test_a_saved_correction_comes_first(self):
        self.save("Poha", 150, 300, 6)
        for text in ("poha", "Pohe", "1 plate poha"):
            answer = self.look_up(text).json()
            self.assertEqual((answer["calories"], answer["protein_g"], answer["items"][0]["source"]), (300, 6, "mine"), text)
        self.assertEqual(self.look_up("100g poha").json()["calories"], 200)

        self.save("POHA", 150, 270)  # again: the new numbers replace the old ones
        self.assertEqual(self.look_up("poha").json()["calories"], 270)
        foods = self.client.get("/my-foods").json()
        self.assertEqual([food["name"] for food in foods], ["Poha"])
        self.assertEqual(self.client.delete(f"/my-foods/{foods[0]['id']}").status_code, 204)
        self.assertEqual(self.look_up("poha").json()["calories"], 248)

    def test_my_own_food(self):
        self.save("2 protein laddoo special", None, 300, 20)  # the numbers of one are saved
        self.assertEqual(self.look_up("protein laddoo special").json()["calories"], 150)
        self.assertEqual(self.look_up("3 protein laddoo special").json()["protein_g"], 30)
        self.save("50g sattu", None, 200, 10)
        self.assertEqual(self.look_up("100g sattu").json()["calories"], 400)

    def test_save_as(self):
        self.assertEqual(self.look_up("2 idlis").json()["save_as"], "Idli")
        self.assertIsNone(self.look_up("2 idli and dal").json()["save_as"])
        for body in ({"name": " ", "calories": 1}, {"name": "x", "calories": -1}, {"name": "x"}):
            self.assertEqual(self.client.post("/my-foods", json=body).status_code, 422)

    # ---------- dishes.json ----------

    def test_every_dish_is_right(self):
        self.assertEqual(get_failed(), [])  # protein x 4 + carbs x 4 + fat x 9 is within 10% of the calories
        for dish in DISHES:
            self.assertAlmostEqual(sum(dish["ingredients"].values()), 100, msg=dish["name"])
            self.assertTrue(dish["weights"] and all(grams > 0 for grams in dish["weights"].values()), dish["name"])
            for name in get_names(dish):  # no name belongs to two dishes
                self.assertIs(find_sure(name, DISH_LIST), dish, name)
        for name, ingredient in INGREDIENTS.items():
            self.assertTrue(ingredient["usda_id"] and ingredient["usda_name"], name)


# The chat uses the same lookup. "send" comes from AssistantTest
class FoodChatTest(PretendApp):
    send = AssistantTest.send

    def meal(self, food):
        data = {"date": TODAY, "meal_type": "lunch", "description": food["name"], "foods": [food]}
        return {"reply": "", "actions": [{"type": "meal", "data": data}]}

    def get_calories(self):
        with Session(self.engine) as db:
            return [meal.calories for meal in db.query(Meal).order_by(Meal.id)]

    def test_the_chat_has_the_same_numbers(self):
        # The AI guesses 400 g here, but 2 idli are 80 g
        self.send(self.meal(read("idli", "rice cake", 400, 2, "piece")), "I ate 2 idli")
        self.client.post("/my-foods", json={"name": "Poha", "grams": 150, "calories": 300})
        self.send(self.meal(read("poha", "rice noodles")), "I ate poha")
        self.assertEqual(self.get_calories(), [97, 300])

    def test_the_chat_asks_which_one(self):
        question = self.send(self.meal(read("biryani", "rice biryani")), "I ate biryani").json()
        self.assertEqual((question["added"], self.get_calories()), ([], []))
        self.assertRegex(question["reply"], r"^Which biryani was it: .+, .+ or .+\?$")
        history = [{"role": "user", "text": "I ate biryani"}, {"role": "assistant", "text": question["reply"]}]
        self.send(self.meal(read("biryani", "rice biryani")), "the egg one", history)
        self.assertEqual(self.get_calories(), [])  # "one" isn't in a name, so it still asks
        self.send(self.meal(read("biryani", "rice biryani")), "egg", history)
        self.assertEqual(self.get_calories(), [406])


# Only used for "send" above, so its own tests don't run twice
del AssistantTest
