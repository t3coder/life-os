# Tests for the accounts. Run them in the backend folder, with the venv on:
#
#   python -m unittest
#
# The most important one: nobody can ever see or change the things of somebody else

import json
import re
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from sqlalchemy import text
from sqlalchemy.orm import Session

from test_assistant import TODAY, PretendApp  # first, because it switches to the pretend database
import test_backup
import account_routes
import database
import main
import passwords
from accounts import UserSession, get_owned_tables
from backup import save_before_accounts
from database import add_users, one_at_a_time
from models import Base, KnownDevice, Login, Meal, Owned, SecurityEvent, User
from row_security import add_row_security

ANNA = {"email": "anna@test.com", "password": "long enough 1"}
BOB = {"email": "bob@test.com", "password": "long enough 2"}

# The only routes that work without logging in
OPEN = {"/health", "/db-check", "/options", "/sign-up", "/log-in", "/log-out", "/demo", "/forgot-password", "/new-password",
        "/check-email", "/passkey/ask", "/passkey/log-in", "/docs", "/redoc", "/openapi.json", "/docs/oauth2-redirect"}
LISTS = ("/assignments", "/study-sessions", "/study-sessions/recent", "/workouts", "/workout-sets", "/workout-sets/recent",
         "/sports", "/football", "/meals", "/meals/recent", "/my-foods", "/sleep", "/sleep/recent", "/subjects",
         "/tasks", "/tasks/recent", "/fun", "/todos", "/todos/recent", "/settings", "/targets")


class AccountTest(PretendApp):
    # The real login this time, so only the database is pretend
    def setUp(self):
        super().setUp()
        del main.app.dependency_overrides[main.get_user_id]
        del main.app.dependency_overrides[main.get_db]
        self.use(self.engine)
        # The list of stolen passwords is on the internet, so it is pretend here
        self.change(passwords, "is_leaked", lambda password: password == "stolen from somewhere")
        self.change(account_routes, "send_mail", lambda *email: None)

    @property
    def http(self):
        self.client.cookies.clear()  # the test client remembers cookies by itself, and here there are more people
        return self.client

    def change(self, thing, name, value):
        changed = patch.object(thing, name, value)
        changed.start()
        self.addCleanup(changed.stop)

    def use(self, engine):
        with Session(engine) as db:
            db.query(User).delete()
            db.commit()
        self.change(database, "engine", engine)

    # Sends a request like a browser with these cookies. who is what enter() gave back
    def ask(self, method, path, who=None, body=None, **headers):
        return self.http.request(method, path, json=body, headers={**(who or {}), **headers})

    # The header with the cookies that an answer sets. old: the cookies before it
    def read_cookies(self, answer, old=None):
        cookies = dict(part.split("=", 1) for part in (old or {}).get("Cookie", "").split("; ") if part)
        cookies |= {name: value for name, value in answer.cookies.items()}
        return {"Cookie": "; ".join(f"{name}={value}" for name, value in cookies.items())}

    # Logs somebody in, and gives back the header for their requests
    def enter(self, person, path="/sign-up", browser=None):
        answer = self.ask("POST", path, browser, person)
        self.assertIn(answer.status_code, (200, 201), answer.text)
        return self.read_cookies(answer, browser)

    # ---------- Logging in ----------

    def test_every_route_needs_a_login(self):
        count = 0
        for path, methods in main.app.openapi()["paths"].items():
            if path in OPEN:
                continue
            for method in methods:
                for headers in ({}, {"Cookie": "tracko=wrong"}, {"Cookie": "tracko="}, {"Authorization": "Bearer abc"}):
                    answer = self.ask(method.upper(), path.replace("{id}", "1"), headers, {})
                    self.assertEqual(answer.status_code, 401, (method, path, answer.text))
                    count += 1
        self.assertGreater(count, 250)

    def test_sign_up_log_in_and_log_out(self):
        first = self.enter(ANNA)
        second = self.enter({**ANNA, "email": " Anna@TEST.com "}, "/log-in")
        self.assertNotEqual(first, second)
        self.assertEqual(self.http.get("/meals", headers=first).status_code, 200)
        self.assertEqual(self.http.post("/log-out", headers=first).status_code, 204)
        self.assertEqual(self.http.get("/meals", headers=first).status_code, 401)
        self.assertEqual(self.http.get("/meals", headers=second).status_code, 200)

    def test_one_account_for_each_email(self):
        self.enter(ANNA)
        answer = self.http.post("/sign-up", json={**ANNA, "email": "ANNA@test.com"})
        self.assertEqual(answer.status_code, 409)

    def test_bad_sign_ups(self):
        easy = ("short", "x" * 201, "aaaaaaaaaaaa", "1234567890", "password123", "Tracko2026!", "anna", "stolen from somewhere")
        for wrong in ({"email": "anna"}, {"email": "a b@test.com"}, *({"password": password} for password in easy)):
            self.assertEqual(self.http.post("/sign-up", json={**ANNA, **wrong}).status_code, 422)

    def test_a_wrong_email_and_a_wrong_password_look_the_same(self):
        self.enter(ANNA)
        one = self.http.post("/log-in", json={**ANNA, "password": "not this one"})
        two = self.http.post("/log-in", json=BOB)
        self.assertEqual((one.status_code, one.json()), (two.status_code, two.json()))
        self.assertEqual(one.status_code, 401)

    def test_guessing_is_stopped(self):
        self.enter(ANNA)
        for _ in range(10):
            self.http.post("/log-in", json={**ANNA, "password": "a guess"})
        self.assertEqual(self.http.post("/log-in", json=ANNA).status_code, 429)

    def test_a_login_ends(self):
        anna = self.enter(ANNA)
        with Session(self.engine) as db:
            db.query(Login).update({"ends_at": datetime.now(timezone.utc) - timedelta(seconds=1)})
            db.commit()
        self.assertEqual(self.http.get("/meals", headers=anna).status_code, 401)

    def test_the_database_has_no_password_and_no_key(self):
        anna = self.enter(ANNA)
        with Session(self.engine) as db:
            self.assertNotIn(ANNA["password"], db.query(User).one().password_hash)
            self.assertNotIn(db.query(Login).one().key_hash, anna["Cookie"])
            self.assertNotIn(db.query(KnownDevice).one().word_hash, anna["Cookie"])

    def test_change_password(self):
        old, phone = self.enter(ANNA), self.enter(ANNA, "/log-in")
        self.assertEqual(self.ask("POST", "/password", old, {"password": "tracko2026"}).status_code, 422)
        answer = self.ask("POST", "/password", old, {"password": "something else"})
        self.assertEqual(answer.status_code, 204, answer.text)
        new = self.read_cookies(answer, old)
        self.assertEqual(self.ask("GET", "/meals", new).status_code, 200)
        for gone in (old, phone):  # logged out everywhere else, and the old key of this browser is worth nothing too
            self.assertEqual(self.ask("GET", "/meals", gone).status_code, 401)
        self.assertEqual(self.ask("POST", "/log-in", None, ANNA).status_code, 401)
        self.enter({**ANNA, "password": "something else"}, "/log-in")

    # ---------- Only your own things ----------

    def fill(self, who, word):
        things = {
            "/assignments": {"title": word}, "/study-sessions": {"date": TODAY, "subject": word, "minutes": 1},
            "/workouts": {"date": TODAY, "exercise": word, "sets": 1, "reps": 1},
            "/workout-sets": {"workout_date": TODAY, "exercise": word, "reps": 1, "weight_kg": 10 if word == "aaa" else 99},
            "/sports": {"name": word, "effort": "light"}, "/football": {"date": TODAY, "sport": "Football", "type": "match", "minutes": 9, "notes": word},
            "/meals": {"date": TODAY, "meal_type": "lunch", "description": word, "calories": 5},
            "/my-foods": {"name": word, "calories": 5}, "/sleep": {"date": TODAY, "bed_time": "23:00", "wake_time": "07:00", "quality": 4, "notes": word},
            "/subjects": {"name": word}, "/tasks": {"date": TODAY, "title": word},
            "/fun": {"title": word, "kind": "movie", "minutes": 5}, "/todos": {"text": word, "date": TODAY},
        }
        ids = {}
        for path, thing in things.items():
            answer = self.http.post(path, json=thing, headers=who)
            self.assertEqual(answer.status_code, 201, (path, answer.text))
            ids[path] = answer.json()["id"]
        self.http.patch("/settings", json={"weight_kg": 50 if word == "aaa" else 99}, headers=who)
        self.http.patch("/targets", json={"calories": 1000 if word == "aaa" else 9999}, headers=who)
        return ids

    def test_nobody_sees_the_things_of_somebody_else(self):
        anna, bob = self.enter(ANNA), self.enter(BOB)
        self.fill(anna, "aaa")
        ids = self.fill(bob, "bbb")
        before = self.http.get("/data", headers=bob).json()["tables"]

        for path in LISTS:  # one after the other, so the database can't mix them up either
            for who, mine, other in ((anna, "aaa", "bbb"), (bob, "bbb", "aaa")):
                words = self.http.get(path, headers=who).text
                self.assertNotIn(other, words, path)
                numbers = re.sub(r'"\w+_at":"[^"]*"', "", words)  # a time can have 99 in it by accident
                self.assertNotIn("99" if mine == "aaa" else "1000", numbers, path)
        self.assertEqual(self.http.get("/workout-sets/recent", headers=anna).json()["heaviest_kg"], 10)
        self.assertNotIn("bbb", self.http.get("/data", headers=anna).text)

        # Anna knows the ids of Bob, and tries everything with them
        for path, id in ids.items():
            self.assertEqual(self.http.delete(f"{path}/{id}", headers=anna).status_code, 404, path)
            self.assertIn(self.http.patch(f"{path}/{id}", json={"date": TODAY, "done": True}, headers=anna).status_code, (404, 405), path)
        self.http.post("/data/reset", json={"word": "RESET", "part": "everything"}, headers=anna)
        self.assertEqual(self.http.get("/data", headers=bob).json()["tables"], before)

    def test_the_ai_only_reads_my_things(self):
        anna, bob = self.enter(ANNA), self.enter(BOB)
        self.fill(anna, "aaa")
        self.fill(bob, "bbb")
        with patch("assistant.ask_groq", return_value={"reply": "Hello.", "actions": [], "tip": "Hello."}) as groq:
            self.http.post("/assistant", json={"message": "hi", "history": []}, headers=anna)
            self.http.post("/tip", json={"part": "today"}, headers=anna)
        self.assertEqual(groq.call_count, 2)
        self.assertIn("aaa", str(groq.call_args_list))
        self.assertNotIn("bbb", str(groq.call_args_list))

    def test_two_people_can_have_the_same_names(self):
        for who in (self.enter(ANNA), self.enter(BOB)):
            for path, thing in (("/subjects", {"name": "CN"}), ("/sports", {"name": "Chess", "effort": "light"}), ("/my-foods", {"name": "Poha", "calories": 5})):
                self.assertEqual(self.http.post(path, json=thing, headers=who).status_code, 201)

    def test_a_backup_goes_in_another_account(self):
        anna, bob = self.enter(ANNA), self.enter(BOB)
        self.fill(anna, "aaa")
        file = self.http.get("/data", headers=anna).json()
        self.assertNotIn("user_id", str(file))
        answer = self.http.post("/data/import", json={"file": file, "replace": True}, headers=bob)
        self.assertEqual(answer.status_code, 200, answer.text)
        self.assertEqual(self.http.get("/data", headers=anna).json()["tables"], file["tables"])
        self.assertEqual(len(self.http.get("/meals", headers=bob).json()), 1)

    def test_every_table_belongs_to_somebody(self):
        shared = {"users", "logins", "known_devices", "backup_codes", "passkeys", "one_time_keys", "security_events", "news_articles"}
        self.assertEqual({table.name for table in get_owned_tables()}, set(Base.metadata.tables) - shared)

    def test_a_session_without_a_user_is_refused(self):
        self.assertRaises(ValueError, UserSession, self.engine, None)

    def test_delete_account(self):
        anna, bob = self.enter(ANNA), self.enter(BOB)
        self.fill(anna, "aaa")
        self.fill(bob, "bbb")
        before = self.http.get("/data", headers=bob).json()["tables"]
        self.assertEqual(self.http.post("/delete-account", json={"word": "delete"}, headers=anna).status_code, 400)
        self.assertEqual(self.http.post("/delete-account", json={"word": "DELETE"}, headers=anna).status_code, 204)
        self.assertEqual(self.http.get("/meals", headers=anna).status_code, 401)
        self.assertEqual(self.http.get("/data", headers=bob).json()["tables"], before)
        with Session(self.engine) as db:
            for model in Owned.__subclasses__():
                self.assertEqual({row.user_id for row in db.query(model)}, {2}, model.__name__)
            for model in (Login, KnownDevice, SecurityEvent):
                self.assertEqual({row.user_id for row in db.query(model)}, {2}, model.__name__)

    # ---------- The old data ----------

    def test_the_first_account_gets_the_old_things(self):
        with Session(self.engine) as db:
            db.add(Meal(date=datetime.now().date(), meal_type="lunch", description="Old meal"))
            db.commit()
        demo = self.enter({}, "/demo")  # a demo is not the first account
        self.assertNotIn("Old meal", self.http.get("/meals", headers=demo).text)
        anna, bob = self.enter(ANNA), self.enter(BOB)
        self.assertEqual([meal["description"] for meal in self.http.get("/meals", headers=anna).json()], ["Old meal"])
        self.assertEqual(self.http.get("/meals", headers=bob).json(), [])

    # ---------- The demo ----------

    def test_every_demo_is_its_own(self):
        one, two = self.enter({}, "/demo"), self.enter({}, "/demo")
        for path in LISTS:
            answer = self.http.get(path, headers=one)
            self.assertEqual(answer.status_code, 200, path)
            if path != "/my-foods" and path != "/workouts":
                self.assertTrue(answer.json(), path)
        count = len(self.http.get("/meals", headers=two).json())
        self.http.post("/data/reset", json={"word": "RESET", "part": "food"}, headers=one)
        self.assertEqual(len(self.http.get("/meals", headers=two).json()), count)

    def test_the_demo_is_about_the_day_of_the_visitor(self):
        here = date.today()
        for sent, wanted in ((here - timedelta(days=1), here - timedelta(days=1)), (here - timedelta(days=9), here), (None, here)):
            demo = self.enter({"today": sent and sent.isoformat()}, "/demo")
            days = {task["date"] for task in self.http.get("/tasks", headers=demo).json()}
            self.assertEqual(days, {wanted.isoformat()})

    def test_an_old_demo_is_deleted(self):
        old = self.enter({}, "/demo")
        with Session(self.engine) as db:
            db.query(User).update({"created_at": datetime.now(timezone.utc) - timedelta(days=2)})
            db.commit()
        self.enter({}, "/demo")
        self.assertEqual(self.http.get("/meals", headers=old).status_code, 401)
        with Session(self.engine) as db:
            self.assertEqual({user_id for (user_id,) in db.query(Meal.user_id)}, {db.query(User).one().id})

    def test_the_demo_can_not_use_up_the_ai(self):
        demo = self.enter({}, "/demo")
        with patch("assistant.ask_groq", return_value={"tip": "Hello."}):
            codes = [self.http.post("/tip", json={"part": "food"}, headers=demo).status_code for _ in range(17)]
        self.assertEqual(codes, [200] * 15 + [429] * 2)


# The same tests on a real PostgreSQL (the database "lifeos_test"), and the step from the old tables
class PostgresAccountTest(AccountTest):
    @classmethod
    def setUpClass(cls):
        test_backup.BackupTest.setUpClass.__func__(cls)

    @classmethod
    def tearDownClass(cls):
        cls.test_engine.dispose()

    def setUp(self):
        test_backup.make_tables(self.test_engine)
        with patch("test_assistant.create_engine", return_value=self.test_engine):
            super().setUp()
        with self.test_engine.begin() as connection:
            connection.execute(text("TRUNCATE users RESTART IDENTITY"))

    # Does all of these at the same moment, each in its own thread
    def at_once(self, calls):
        with ThreadPoolExecutor(len(calls)) as pool:
            return [future.result() for future in [pool.submit(call) for call in calls]]

    # Every request needs the database twice: to see who you are, and for your things. If a request keeps the first
    # connection while it waits for the second, then many requests at once all wait for each other
    def test_many_requests_at_once(self):
        anna = self.enter(ANNA)
        start = time.monotonic()
        answers = self.at_once([lambda: self.http.get("/meals", headers=anna)] * 40)
        self.assertEqual({answer.status_code for answer in answers}, {200})
        self.assertLess(time.monotonic() - start, 15)

    # On the Settings page you can type your weight and go on to your height before the first one is saved
    def test_the_first_two_settings_at_once(self):
        for n in range(8):
            who = self.enter({"email": f"{n}@test.com", "password": "long enough 1"})
            for path, one, two in (("/settings", {"weight_kg": 70}, {"height_cm": 180}), ("/targets", {"calories": 2000}, {"protein_g": 120})):
                answers = self.at_once([lambda body=body: self.http.patch(path, json=body, headers=who) for body in (one, two)])
                self.assertEqual({answer.status_code for answer in answers}, {200}, path)
                self.assertLessEqual({**one, **two}.items(), self.http.get(path, headers=who).json().items(), path)

    def test_the_old_tables_get_users(self):
        with self.test_engine.begin() as connection:
            for table in get_owned_tables():
                connection.execute(text(f"ALTER TABLE {table.name} DROP COLUMN user_id CASCADE"))  # its indexes go too
            for name in ("sports", "my_foods", "subjects"):
                connection.execute(text(f"ALTER TABLE {name} ADD CONSTRAINT {name}_name_key UNIQUE (name)"))
            connection.execute(text("CREATE UNIQUE INDEX sports_name_small_letters ON sports (lower(name))"))
            connection.execute(text("INSERT INTO subjects (name) VALUES ('CN')"))
            connection.execute(text("INSERT INTO sports (name, effort, has_goals) VALUES ('Football', 'medium', true)"))
            connection.execute(text("INSERT INTO settings (id, weight_kg) VALUES (1, 68)"))

        # What main.py does when the backend starts, here with four backends at the same moment
        def start():
            with one_at_a_time(self.test_engine):
                file = save_before_accounts(self.test_engine, Path(folder))
                add_users(self.test_engine, get_owned_tables())
                add_row_security(self.test_engine, get_owned_tables())
                return file

        with TemporaryDirectory() as folder:
            files = [file for file in self.at_once([start] * 4) if file]
            self.assertEqual(len(files), 1)  # only the first one had something to do
            backup = json.loads(files[0].read_text(encoding="utf-8"))
        self.assertEqual(backup["tables"]["subjects"], [{"id": 1, "name": "CN", "exam_date": None}])
        anna, bob = self.enter(ANNA), self.enter(BOB)
        self.assertEqual([sport["name"] for sport in self.http.get("/sports", headers=anna).json()], ["Football"])
        self.assertEqual([subject["name"] for subject in self.http.get("/subjects", headers=anna).json()], ["CN"])
        self.assertEqual(self.http.get("/settings", headers=anna).json()["weight_kg"], 68)
        self.assertEqual(self.http.post("/subjects", json={"name": "CN"}, headers=bob).status_code, 201)
        self.assertEqual(self.http.patch("/settings", json={"weight_kg": 80}, headers=bob).status_code, 200)
        self.enter({}, "/demo")
        # The file can be imported, here by Bob
        answer = self.http.post("/data/import", json={"file": backup, "replace": True}, headers=bob)
        self.assertEqual(answer.status_code, 200, answer.text)
        self.assertEqual(self.http.get("/settings", headers=bob).json()["weight_kg"], 68)


if __name__ == "__main__":
    unittest.main()
