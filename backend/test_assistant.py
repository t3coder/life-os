# Tests for the AI chat. Run them in the backend folder, with the venv on:
#
#   python -m unittest
#
# Groq, USDA and the database are all pretend here, so nothing real is used or saved

import json
import os
import unittest
from contextlib import contextmanager
from datetime import date, datetime, timedelta, timezone
from unittest.mock import patch

# This must come before main is imported. "sqlite://" is an empty database in memory
os.environ.update(DATABASE_URL="sqlite://", GROQ_API_KEY="secret-test-key", USDA_API_KEY="secret-test-key")

import httpx
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

import accounts
import ai_models
import guard
import main
from accounts import UserSession
from assistant import clean_reply
from models import Base, Meal, StudySession, Targets, Todo, User, WorkoutSet

TODAY = date.today().isoformat()
RealClient = httpx.Client

RICE = {"name": "cooked white rice", "amount": 200, "unit": "g", "grams": 200, "usda_search": "rice white cooked"}
MEAL = {"type": "meal", "data": {"date": TODAY, "meal_type": "lunch", "description": "200g rice", "foods": [RICE]}}
TODO = {"type": "todo", "data": {"text": "Buy milk", "date": TODAY}}


# Everything that wants to go to the internet goes to answer(request) instead
@contextmanager
def pretend_internet(answer):
    def pretend_client(**options):
        return RealClient(transport=httpx.MockTransport(answer), **options)

    ai_models.room_again.clear()
    with patch("httpx.Client", pretend_client), patch("ai_models.client", pretend_client()):
        yield


# The app with an empty pretend database. test_voice.py uses it too
class PretendApp(unittest.TestCase):
    def setUp(self):
        # StaticPool: every connection uses the same database in memory
        self.engine = create_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
        Base.metadata.create_all(self.engine)

        self.log_in_as(1, self.engine)
        # The same things that a browser sends along from our own page
        self.client = TestClient(main.app, headers={"Origin": "http://localhost:5173"})
        self.groq_requests = []
        for limit in (*accounts.ALL_LIMITS, accounts.asks, guard.MOST_REQUESTS, main.imports, main.news_limit):
            limit.tries.clear()

    # From here on every request is from this user, without a password. test_accounts.py tests the real login
    def log_in_as(self, user_id, engine):
        with Session(engine) as db:
            if db.get(User, user_id) is None:
                db.add(User(id=user_id, email=f"{user_id}@test.com", password_hash="", created_at=datetime.now(timezone.utc)))
                db.commit()

        def get_test_db():
            with UserSession(engine, user_id) as db:
                yield db

        def get_open_test_db():
            with Session(engine) as db:
                yield db

        main.app.dependency_overrides |= {
            main.get_db: get_test_db, main.get_open_db: get_open_test_db, main.get_user_id: lambda: user_id,
        }

    def tearDown(self):
        main.app.dependency_overrides.clear()
        self.engine.dispose()

    def count(self, table):
        with Session(self.engine) as db:
            return db.query(table).count()


class TipTest(PretendApp):
    def ask(self, tip):
        with patch("assistant.ask_json", return_value={"tip": tip}) as self.asked:
            return self.client.post("/tip", json={"part": "food"})

    def test_gives_a_tip_with_a_short_question(self):
        answer = self.ask("Eat some paneer, because you have no protein yet.")
        self.assertEqual(answer.json(), {"tip": "Eat some paneer, because you have no protein yet."})
        models, messages, shape, _ = self.asked.call_args.args
        self.assertEqual(models[0], "openai/gpt-oss-20b")
        self.assertEqual(list(shape["properties"]), ["tip"])  # so there is no way to save something
        self.assertLess(sum(len(message["content"]) for message in messages), 2500)

    def test_leaves_out_a_made_up_number(self):
        answer = self.ask("You had 999 calories. Eat dinner early.")
        self.assertEqual(answer.json(), {"tip": "Eat dinner early."})

    def test_an_unknown_page_is_refused(self):
        self.assertEqual(self.client.post("/tip", json={"part": "news"}).status_code, 422)


class AssistantTest(PretendApp):
    # Sends a message to /assistant. "groq" is the answer that the pretend Groq gives
    def send(self, groq, message="hello", history=(), voice=False):
        def answer(request):
            if "groq.com" not in str(request.url):  # USDA: 100 g of rice
                nutrients = [{"nutrientId": 1008, "value": 129}, {"nutrientId": 1003, "value": 2.67}]
                return httpx.Response(200, json={"foods": [
                    {"description": "Rice, white, cooked", "foodNutrients": nutrients},
                ]})
            self.groq_requests.append(json.loads(request.content))
            if isinstance(groq, Exception):
                raise groq
            if isinstance(groq, httpx.Response):
                return groq
            return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps(groq)}}]})

        with pretend_internet(answer):
            return self.client.post("/assistant", json={"message": message, "history": list(history), "voice": voice})

    # ---------- Actions ----------

    def test_valid_action_is_saved(self):
        answer = self.send({"reply": "", "actions": [TODO]}).json()
        self.assertEqual(self.count(Todo), 1)
        self.assertEqual(answer, {
            "reply": "Added To-do: Buy milk.",
            "added": [{"type": "todo", "id": 1, "label": "To-do: Buy milk"}],
        })

    def test_meal_gets_its_numbers_from_the_lookup(self):
        lie = {"type": "meal", "data": {**MEAL["data"], "calories": 9999, "protein_g": 500}}
        answer = self.send({"reply": "That is 9999 calories.", "actions": [lie]}).json()
        with Session(self.engine) as db:
            meal = db.query(Meal).one()
            self.assertEqual((meal.calories, meal.protein_g), (263, 5.1))
        self.assertNotIn("9999", answer["reply"])
        self.assertEqual(len(self.groq_requests), 1)  # one Groq call for each message, also with food

    def test_invalid_action_is_skipped(self):
        sleep = {"type": "sleep", "data": {"date": TODAY, "bed_time": "23:00", "wake_time": None, "quality": 3}}
        answer = self.send({"reply": "I've logged your sleep.", "actions": [sleep]}).json()
        self.assertEqual(answer["added"], [])
        self.assertEqual(answer["reply"], "I didn't add the sleep: wake time is missing.")

    def test_two_actions_in_one_message(self):
        answer = self.send({"reply": "", "actions": [MEAL, TODO]}).json()
        self.assertEqual([item["type"] for item in answer["added"]], ["meal", "todo"])
        self.assertEqual((self.count(Meal), self.count(Todo)), (1, 1))

    def test_a_bad_action_does_not_stop_the_good_one(self):
        bad = {"type": "sport", "data": {"date": TODAY, "type": "match", "minutes": 0}}
        answer = self.send({"reply": "", "actions": [bad, TODO]}).json()
        self.assertEqual([item["type"] for item in answer["added"]], ["todo"])
        self.assertIn("I didn't add the sport session", answer["reply"])

    def test_only_the_allowed_actions(self):
        self.send({"reply": "", "actions": [TODO]})
        actions = [{"type": "delete_todo", "data": {"id": 1}}, {"type": "todo"}, "nonsense"]
        answer = self.send({"reply": "", "actions": actions})
        self.assertEqual((answer.status_code, answer.json()["added"], self.count(Todo)), (200, [], 1))

    def test_a_day_that_is_still_to_come(self):
        tomorrow = (date.today() + timedelta(days=1)).isoformat()
        meal = {"type": "meal", "data": {**MEAL["data"], "date": tomorrow}}
        self.assertEqual(self.send({"reply": "", "actions": [meal]}).json()["added"], [])

    def test_only_three_tasks_a_day(self):
        tasks = [{"type": "task", "data": {"title": f"Task {n}", "date": TODAY}} for n in range(4)]
        answer = self.send({"reply": "", "actions": tasks}).json()
        self.assertEqual(len(answer["added"]), 3)
        self.assertIn("You already have 3 for this day", answer["reply"])

    def test_three_sets_can_be_undone(self):
        push_up = {"type": "gym_set", "data": {"workout_date": TODAY, "exercise": "Push-up", "reps": 10, "weight_kg": None}}
        answer = self.send({"reply": "", "actions": [push_up] * 3}).json()
        self.assertEqual(answer["reply"], "Added Push-up, 10 reps (3 times).")
        for item in answer["added"]:
            self.assertEqual(self.client.delete(f"/workout-sets/{item['id']}").status_code, 204)
        self.assertEqual(self.count(WorkoutSet), 0)

    # ---------- Study ----------

    TIMER = {"type": "timer", "data": {"subject": "cn", "topic": None, "planned_minutes": 120}}
    STUDY = {"type": "study", "data": {"date": TODAY, "subject": "CN", "topic": None, "minutes": 120}}
    CN = {"type": "subject", "data": {"name": "CN", "exam_date": None}}

    def test_a_new_subject_and_the_timer(self):
        # The timer comes first here, but it needs the subject
        answer = self.send({"reply": "I've started it.", "actions": [self.TIMER, self.CN]}).json()
        self.assertEqual(answer["reply"], "Added Subject: CN. Started the focus timer, CN, 2h.")
        self.assertEqual([item["type"] for item in answer["added"]], ["subject", "timer"])
        [session] = self.client.get("/study-sessions").json()
        self.assertEqual((session["subject"], session["planned_minutes"], session["ended_at"]), ("CN", 120, None))
        # Only one can run
        again = self.send({"reply": "", "actions": [self.TIMER]}).json()
        self.assertEqual((again["added"], again["reply"]), ([], "I didn't start the timer: A study session is already running."))
        # Undo
        self.assertEqual(self.client.delete(f"/study-sessions/{session['id']}").status_code, 204)
        self.assertEqual(self.client.get("/study-sessions").json(), [])

    def test_the_timer_can_be_stopped(self):
        stop = {"type": "stop_timer", "data": {"subject": None}}
        answer = self.send({"reply": "", "actions": [stop]}).json()
        self.assertEqual(answer["reply"], "I didn't stop the timer: The focus timer isn't running.")
        # The pretend database forgets time zones, so main.py can't end a real session here
        ended = StudySession(subject="CN", actual_minutes=95)
        with patch.dict(main.ASSISTANT_ACTIONS, stop_timer=(None, lambda db: ended)):
            answer = self.send({"reply": "", "actions": [stop]}).json()
        self.assertEqual(answer, {
            "reply": "Stopped the focus timer. You studied CN for 1h 35m.", "added": [], "changed": ["timer"],
        })

    def test_an_unknown_subject_is_asked_first(self):
        first = self.send({"reply": "", "actions": [self.STUDY]}, "I studied CN for 2 hours").json()
        self.assertEqual(first, {"reply": "CN isn't in your subjects yet. Should I add it?", "added": []})
        history = [{"role": "user", "text": "I studied CN for 2 hours"}, {"role": "assistant", "text": first["reply"]}]
        self.assertEqual(self.send({"reply": "", "actions": [self.STUDY]}, "no", history).json()["added"], [])
        answer = self.send({"reply": "", "actions": [self.STUDY]}, "yes", history).json()
        self.assertEqual(answer["reply"], "CN is in your subjects now. Added Studied CN, 2h.")
        [session] = self.client.get("/study-sessions").json()
        self.assertEqual(session["actual_minutes"], 120)

    def test_study_time_that_cannot_be_true(self):
        self.client.post("/subjects", json={"name": "CN"})
        tomorrow = (date.today() + timedelta(days=1)).isoformat()
        for wrong in ({"minutes": 0}, {"minutes": 5000}, {"date": tomorrow}, {"subject": " "}):
            action = {"type": "study", "data": {**self.STUDY["data"], **wrong}}
            self.assertEqual(self.send({"reply": "", "actions": [action]}).json()["added"], [], wrong)
        self.assertEqual(self.client.get("/study-sessions").json(), [])

    def test_study_of_another_day_counts_for_that_day(self):
        day = date.today() - timedelta(days=2)
        saved = self.client.post("/study-sessions", json={"date": day.isoformat(), "subject": "CN", "minutes": 90})
        self.assertEqual(saved.status_code, 201)
        started = datetime.fromisoformat(saved.json()["started_at"])
        started = started if started.tzinfo else started.replace(tzinfo=timezone.utc)  # the pretend database forgets it
        self.assertEqual(started.astimezone().date(), day)

    # ---------- The reply ----------

    def test_reply_never_claims_something_that_was_not_saved(self):
        answer = self.send({"reply": "Added your lunch! How long did you sleep?", "actions": []}).json()
        self.assertEqual(answer["reply"], "How long did you sleep?")

    def test_reply_keeps_real_numbers_and_drops_made_up_ones(self):
        with UserSession(self.engine, 1) as db:
            db.add(Targets(id=1, protein_g=110))
            db.commit()
        reply = "You have 110 g protein left. You haven't logged a meal yet. Paneer has 18 g protein."
        answer = self.send({"reply": reply, "actions": []}).json()
        self.assertEqual(answer["reply"], "You have 110 g protein left. You haven't logged a meal yet.")

    def test_groq_gets_the_summary_and_the_history(self):
        self.send({"reply": "Hi.", "actions": []}, "and today?", [{"role": "user", "text": "earlier"}])
        messages = self.groq_requests[0]["messages"]
        self.assertIn(TODAY, messages[1]["content"])
        self.assertEqual([m["content"] for m in messages[2:]], ["earlier", "and today?"])

    # ---------- Talking with it ----------

    # Sends one meal at a certain hour, and gives back which meal it became
    def meal_at(self, hour, message, chosen, history=()):
        class Clock(datetime):
            @classmethod
            def now(cls, tz=None):
                return cls.combine(date.today(), datetime.min.time()).replace(hour=hour)

        meal = {"type": "meal", "data": {**MEAL["data"], "meal_type": chosen}}
        with patch("assistant.datetime", Clock):
            answer = self.send({"reply": "", "actions": [meal]}, message, history).json()
        with Session(self.engine) as db:
            return db.get(Meal, answer["added"][0]["id"]).meal_type

    def test_the_ai_knows_when_a_message_was_spoken(self):
        self.send({"reply": "Hi.", "actions": []}, "hi", voice=True)
        self.send({"reply": "Hi.", "actions": []}, "hi")
        spoken, typed = [[m["content"] for m in request["messages"]] for request in self.groq_requests]
        self.assertIn("was spoken", spoken[-2])
        self.assertEqual(len(spoken), len(typed) + 1)
        self.assertFalse(any("was spoken" in text for text in typed))

    def test_an_unlikely_amount_is_asked_first(self):
        # The AI asks it by itself
        question = "That is a lot. Did you mean 100 grams?"
        answer = self.send({"reply": question, "actions": []}, "I ate 100 pounds of paneer", voice=True).json()
        self.assertEqual(answer, {"reply": question, "added": []})
        # The AI takes it as it is, and then Python asks
        meal = {"type": "meal", "data": {**MEAL["data"], "foods": [{**RICE, "name": "paneer", "grams": 45359}]}}
        answer = self.send({"reply": "", "actions": [meal]}, "I ate 100 pounds of paneer").json()
        self.assertEqual(answer, {"reply": "Did you mean 100 grams of paneer?", "added": []})
        self.assertEqual(self.count(Meal), 0)

    def test_a_big_amount_is_fine_after_you_said_yes(self):
        meal = {"type": "meal", "data": {**MEAL["data"], "foods": [{**RICE, "grams": 2000}]}}
        first = self.send({"reply": "", "actions": [meal]}, "I ate 2 kg of rice").json()
        self.assertEqual(first["added"], [])
        history = [{"role": "user", "text": "I ate 2 kg of rice"}, {"role": "assistant", "text": first["reply"]}]
        self.assertEqual(len(self.send({"reply": "", "actions": [meal]}, "yes, 2000", history).json()["added"]), 1)

    def test_made_up_calories_are_still_dropped_from_questions(self):
        reply = "Did you mean the 320 calories one? Did you know paneer has 18 g protein?"
        self.assertNotIn("320", self.send({"reply": reply, "actions": []}).json()["reply"])
        self.assertNotIn("18 g", self.send({"reply": reply, "actions": []}).json()["reply"])

    # At 22:18 this went wrong: the 18 of the time was taken for "18 calories"
    def test_the_time_is_not_a_number_of_calories(self):
        summary = "Now: Tuesday 2026-12-29, 22:18\nCalories today: 500 cal (no target)"
        self.assertEqual(clean_reply("Paneer has 18 g protein. You had 500 cal.", summary), "You had 500 cal.")

    def test_normal_talk_gets_a_normal_reply(self):
        answer = self.send({"reply": "Hi! You have a CN lab today.", "actions": []}, "Hi").json()
        self.assertEqual(answer["reply"], "Hi! You have a CN lab today.")
        # Even if the AI says nothing at all, the reply isn't about adding things
        answer = self.send({"reply": "", "actions": []}, "Hi").json()
        self.assertTrue(answer["reply"])
        self.assertNotRegex(answer["reply"], "add|log|save")
        self.assertIn("Always answer", self.groq_requests[0]["messages"][0]["content"])

    def test_the_meal_comes_from_the_time(self):
        hours = {0: "breakfast", 10: "breakfast", 11: "lunch", 15: "lunch", 16: "snack", 18: "snack", 19: "dinner", 23: "dinner"}
        for hour, meal in hours.items():
            wrong = "lunch" if meal == "dinner" else "dinner"
            self.assertEqual(self.meal_at(hour, "I ate 200g rice", wrong), meal, hour)

    def test_i_can_say_which_meal_it_was(self):
        self.assertEqual(self.meal_at(22, "I had 200g rice for lunch", "lunch"), "lunch")
        self.assertEqual(self.meal_at(22, "I ate 200g rice this morning", "breakfast"), "breakfast")
        asked = [{"role": "user", "text": "rice for lunch"}, {"role": "assistant", "text": "How many grams?"}]
        self.assertEqual(self.meal_at(22, "200", "lunch", asked), "lunch")
        # An older meal that is finished says nothing about this one
        done = [{"role": "user", "text": "rice for lunch"}, {"role": "assistant", "text": "Added rice, 258 cal."}]
        self.assertEqual(self.meal_at(22, "I ate 200g rice", "lunch", done), "dinner")

    def test_fifty_finishes_the_paneer_meal(self):
        first = self.send({"reply": "How many grams of paneer?", "actions": []}, "I ate paneer").json()
        self.assertEqual(first["reply"], "How many grams of paneer?")
        history = [{"role": "user", "text": "I ate paneer"}, {"role": "assistant", "text": first["reply"]}]
        meal = {"type": "meal", "data": {**MEAL["data"], "description": "50g paneer", "foods": [{**RICE, "grams": 50}]}}
        answer = self.send({"reply": "", "actions": [meal]}, "50", history).json()
        sent = [m["content"] for m in self.groq_requests[-1]["messages"][2:]]
        self.assertEqual(sent, ["I ate paneer", "How many grams of paneer?", "50"])
        self.assertEqual(answer["added"][0]["label"], "50g paneer, 66 cal, 1.3 g protein")
        self.assertEqual(self.count(Meal), 1)

    # ---------- Groq failing ----------

    def test_every_model_is_full(self):
        for headers, wait in (({"retry-after": "44.2"}, "45 seconds"), ({"retry-after": "600"}, "10 minutes"), ({}, "20 seconds")):
            answer = self.send(httpx.Response(429, headers=headers))
            text = f"pAI used up its free questions for now. It can answer again in {wait}"
            self.assertEqual((answer.status_code, answer.json()["detail"]), (503, text))

    def test_groq_forgets_the_json(self):
        def error(written):
            return httpx.Response(400, json={"error": {"code": "json_validate_failed", "failed_generation": written}})

        answer = self.send(error("Start with your CN lab. I've added a to-do."))
        self.assertEqual((answer.status_code, answer.json()), (200, {"reply": "Start with your CN lab.", "added": []}))
        self.assertEqual(self.send(error('{"reply": "cut o')).status_code, 502)

    def test_groq_fails_in_other_ways(self):
        strange = httpx.Response(200, json={"choices": [{"message": {"content": '{"reply": "cut o'}}]})
        for problem in (httpx.Response(500), httpx.Response(401), httpx.ConnectError("no internet"), strange):
            answer = self.send(problem)
            self.assertEqual(answer.status_code, 502)
            self.assertTrue(answer.json()["detail"])
            self.assertNotIn("secret-test-key", answer.text)


if __name__ == "__main__":
    unittest.main()
