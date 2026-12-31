# Tests for export, import and reset. Run them in the backend folder, with the venv on:
#
#   python -m unittest
#
# These tests delete everything again and again. So they use their own database, "lifeos_test",
# and they refuse to start on any other one. Your real "lifeos" database is never opened here

import atexit
import copy
import unittest
from pathlib import Path

from dotenv import dotenv_values
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from sqlalchemy.exc import OperationalError

from test_assistant import TODAY, PretendApp  # first, because it switches to the pretend database
import main
from accounts import UserSession
from backup import PARTS, get_tables
from database import add_new_columns
from models import Base, NewsArticle
from row_security import add_row_security
from sports import add_football

TEST_DATABASE = "lifeos_test"


# The same PostgreSQL as the real app, but another database in it. It is made here if it isn't there yet
def open_test_database():
    url = make_url(dotenv_values(Path(__file__).parent / ".env")["DATABASE_URL"])
    server = create_engine(url.set(database="postgres"), isolation_level="AUTOCOMMIT")
    with server.connect() as connection:
        if not connection.scalar(text("SELECT 1 FROM pg_database WHERE datname = :name"), {"name": TEST_DATABASE}):
            connection.execute(text(f"CREATE DATABASE {TEST_DATABASE}"))
    server.dispose()
    engine = create_engine(url.set(database=TEST_DATABASE))
    wait_for_my_turn(engine)
    return engine


my_turn = None  # the connection that holds the lock


# If the tests run in two windows at the same time, they would delete each other's tables.
# So the first one locks the database, and the second one waits here until the first is done
def wait_for_my_turn(engine):
    global my_turn
    if my_turn is None:
        my_turn = engine.connect().execution_options(isolation_level="AUTOCOMMIT")
        my_turn.execute(text("SELECT pg_advisory_lock(1)"))
        atexit.register(my_turn.close)


# Stops the test if this isn't the test database. It asks the database itself
def refuse_real_database(engine):
    with engine.connect() as connection:
        name = connection.scalar(text("SELECT current_database()"))
    if name != TEST_DATABASE:
        raise RuntimeError(f"These tests delete everything, so they only run on {TEST_DATABASE}")


# New empty tables, with Row Level Security on them like in the real app
def make_tables(engine):
    refuse_real_database(engine)
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    add_row_security(engine, get_tables(), shared=[NewsArticle.__table__])


class BackupTest(PretendApp):
    @classmethod
    def setUpClass(cls):
        try:
            cls.test_engine = open_test_database()
            refuse_real_database(cls.test_engine)
        except (OperationalError, KeyError):
            raise unittest.SkipTest("PostgreSQL isn't running, so the backup tests can't run")

    @classmethod
    def tearDownClass(cls):
        cls.test_engine.dispose()

    def setUp(self):
        super().setUp()
        make_tables(self.test_engine)
        main.imports.most = 1000  # these tests import more files in a second than you do in a year
        self.log_in_as(1, self.test_engine)
        with UserSession(self.test_engine, 1) as db:
            add_football(db)
            db.commit()
        self.fill()

    # Adds something to every table, the same way as the pages do
    def fill(self):
        things = {
            "/assignments": {"title": "CN lab", "subject": "CN", "due_date": "2026-12-30"},
            "/workouts": {"date": TODAY, "exercise": "Squat", "sets": 3, "reps": 10, "weight_kg": 22.5},
            "/workout-sets": {"workout_date": TODAY, "exercise": "Push-up", "reps": 10},
            "/sports": {"name": "Badminton", "effort": "hard"},
            "/football": {"date": TODAY, "type": "match", "minutes": 90, "goals": 2, "notes": "3-1 ⚽ \"won\""},
            "/meals": {"date": TODAY, "meal_type": "lunch", "description": "पनीर, 100g", "calories": 300, "protein_g": 18.3},
            "/my-foods": {"name": "Poha", "grams": 150, "calories": 300, "protein_g": 6.5},
            "/sleep": {"date": TODAY, "bed_time": "23:30", "wake_time": "07:10", "quality": 4},
            "/subjects": {"name": "CN", "exam_date": "2027-01-09"},
            "/tasks": {"date": TODAY, "title": "Revise"},
            "/fun": {"title": "Dune", "kind": "movie", "minutes": 155},
            "/todos": {"text": "Buy milk", "date": TODAY},
        }
        for path, thing in things.items():
            for n in range(2):
                # The app doesn't allow the same subject or movie twice
                extra = {"/subjects": {"name": f"CN {n}"}, "/fun": {"title": f"Dune {n}"},
                         "/my-foods": {"name": f"Poha {'ab'[n]}"},
                         "/sports": {"name": f"Badminton {n}"}, "/football": {"sport": ["Football", "Badminton 0"][n]}}.get(path, {})
                answer = self.client.post(path, json={**thing, **extra})
                self.assertEqual(answer.status_code, 201, (path, answer.text))
        self.client.post("/study-sessions/start", json={"subject": "CN"})
        self.client.patch("/settings", json={"weight_kg": 68.4, "height_cm": 178})
        self.client.patch("/targets", json={"calories": 2400, "sleep_hours": 7.5})

    def get_data(self):
        return self.client.get("/data").json()["tables"]

    # Without the ids, because after an import every row has a new one
    def get_things(self, tables=None):
        tables = tables or self.get_data()
        return {name: [{**row, "id": None} for row in rows] for name, rows in tables.items()}

    # Football is the one thing that stays after a reset
    def assert_empty(self):
        data = self.get_data()
        self.assertEqual([sport["name"] for sport in data.pop("sports")], ["Football"])
        self.assertFalse(any(data.values()))

    def reset(self, word="RESET", part="everything"):
        return self.client.post("/data/reset", json={"word": word, "part": part})

    # Makes the database refuse one kind of change in one table, to see what happens halfway
    def break_table(self, table, change):
        with self.test_engine.begin() as connection:
            connection.execute(text(
                "CREATE OR REPLACE FUNCTION refuse() RETURNS trigger LANGUAGE plpgsql AS "
                "$$ BEGIN RAISE EXCEPTION 'pretend problem'; END $$"
            ))
            connection.execute(text(f"CREATE TRIGGER refuse BEFORE {change} ON {table} FOR EACH ROW EXECUTE FUNCTION refuse()"))

    def test_these_tests_refuse_the_real_database(self):
        self.assertRaises(RuntimeError, refuse_real_database, create_engine(self.test_engine.url.set(database="postgres")))
        self.assertEqual(main.engine.dialect.name, "sqlite")  # the app itself isn't on the real one either

    # ---------- Export, reset, import ----------

    def test_export_reset_import_gives_the_same_data(self):
        file = self.client.get("/data").json()
        self.assertTrue(all(file["tables"].values()))  # there is something in every table
        self.assertEqual(self.reset().status_code, 200)
        self.assert_empty()

        check = self.client.post("/data/check", json={"file": file}).json()
        self.assertEqual((check["rows"], check["has_data"]), (sum(map(len, file["tables"].values())), False))
        self.assert_empty()  # a check saves nothing

        self.assertEqual(self.client.post("/data/import", json={"file": file}).status_code, 200)
        self.assertEqual(self.get_things(), self.get_things(file["tables"]))

    def test_after_an_import_i_can_add_things(self):
        file = self.client.get("/data").json()
        file["tables"]["todos"][0]["id"] = 500
        self.client.post("/data/import", json={"file": file, "replace": True})
        answer = self.client.post("/todos", json={"text": "New", "date": TODAY})
        self.assertEqual(answer.status_code, 201)

    def test_import_replaces_only_if_i_say_so(self):
        file = self.client.get("/data").json()
        self.client.post("/todos", json={"text": "Later", "date": TODAY})
        before = self.get_data()
        self.assertEqual(self.client.post("/data/import", json={"file": file}).status_code, 400)
        self.assertEqual(self.get_data(), before)
        self.assertEqual(self.client.post("/data/import", json={"file": file, "replace": True}).status_code, 200)
        self.assertEqual(self.get_things(), self.get_things(file["tables"]))

    def test_a_backup_from_before_there_were_accounts(self):
        file = self.client.get("/data").json()
        file["tables"]["news_articles"] = [{"id": 1, "title": "Hiring", "url": "https://a.b"}]
        self.assertEqual(self.client.post("/data/import", json={"file": file, "replace": True}).status_code, 200)
        self.assertEqual(self.get_things(), self.get_things({name: file["tables"][name] for name in self.get_data()}))

    def test_a_backup_from_before_the_other_sports(self):
        file = self.client.get("/data").json()
        del file["tables"]["sports"], file["tables"]["my_foods"]
        for session in file["tables"]["football_sessions"]:
            del session["sport"]
        answer = self.client.post("/data/import", json={"file": file, "replace": True})
        self.assertEqual(answer.status_code, 200, answer.text)
        self.assertEqual({session["sport"] for session in self.get_data()["football_sessions"]}, {"Football"})
        self.assertEqual([sport["name"] for sport in self.get_data()["sports"]], ["Football"])

    # ---------- Reset ----------

    def test_wrong_word_deletes_nothing(self):
        before = self.get_data()
        for word in ("", "reset", "RESET ", "RESETT", "yes"):
            answer = self.reset(word)
            self.assertEqual(answer.status_code, 400)
            self.assertIn("Nothing was deleted", answer.json()["detail"])
        for body in ({"part": "everything"}, {"word": "RESET"}, {"word": None, "part": "everything"}, {}):
            self.assertEqual(self.client.post("/data/reset", json=body).status_code, 422)
        self.assertEqual(self.reset(part="everythin").status_code, 400)
        self.assertEqual(self.get_data(), before)

    def test_an_error_halfway_deletes_nothing(self):
        before = self.get_data()
        for table in get_tables():
            self.break_table(table.name, "DELETE")
            answer = self.reset()
            self.assertEqual((answer.status_code, "nothing was deleted" in answer.json()["detail"]), (400, True))
            self.assertEqual(self.get_data(), before)
            with self.test_engine.begin() as connection:
                connection.execute(text(f"DROP TRIGGER refuse ON {table.name}"))

    def test_reset_only_one_part(self):
        for part, models in PARTS.items():
            before = self.get_data()
            self.assertEqual(self.reset(part=part).status_code, 200)
            gone = {model.__tablename__ for model in models}
            after = self.get_data()
            if part == "sports":
                self.assertEqual([sport["name"] for sport in after["sports"]], ["Football"])
                after["sports"] = []
            self.assertEqual(after, {name: [] if name in gone else rows for name, rows in before.items()})

    def test_every_table_is_in_one_part(self):
        names = [model.__tablename__ for models in PARTS.values() for model in models]
        self.assertEqual(sorted(names), sorted(table.name for table in get_tables()))

    def test_after_a_reset_every_list_is_empty(self):
        self.reset()
        for path in ("/assignments", "/study-sessions", "/workouts", "/workout-sets", "/football", "/meals",
                     "/sleep", "/subjects", "/tasks", "/fun", "/todos"):
            answer = self.client.get(path)
            self.assertEqual((answer.status_code, answer.json()), (200, []), path)
        self.assertEqual(self.client.get("/settings").json(), {"weight_kg": None, "height_cm": None})
        self.assertEqual(self.client.get("/targets").json()["calories"], None)

    # ---------- Bad files ----------

    def test_a_bad_file_changes_nothing(self):
        good = self.client.get("/data").json()
        before = self.get_data()

        def change(table, **values):
            file = copy.deepcopy(good)
            file["tables"][table][-1].update(values)
            return file

        no_meals = copy.deepcopy(good)
        del no_meals["tables"]["meals"]
        no_title = copy.deepcopy(good)
        del no_title["tables"]["assignments"][0]["title"]
        bad_files = {
            "not a Tracko backup": {}, "is not a Tracko backup": {"app": "LifeOS", "tables": []},
            "another version": {**good, "version": 2}, "meals is missing": no_meals,
            "doesn't know: secrets": {**good, "tables": {**good["tables"], "secrets": []}},
            "title is missing": no_title,
            "meals, number 2: calories must be a whole number": change("meals", calories="many"),
            "calories must be": change("meals", calories=2**40), "protein_g must be a number": change("meals", protein_g=True),
            "date must be a date": change("sleep_logs", date="2026-13-45"),
            "bed_time must be a time": change("sleep_logs", bed_time="late"),
            "started_at must be": change("study_sessions", started_at="2026-12-29T10:00:00"),
            "done must be true or false": change("todos", done="yes"), "text must be text": change("todos", text="a\x00b"),
            "doesn't know: colour": change("meals", colour="red"),
            "the same id": change("meals", id=good["tables"]["meals"][0]["id"]),
            "the same name": change("subjects", name=good["tables"]["subjects"][0]["name"]),
            "there can only be one": change("targets", id=7),
            "my foods: the same name": change("my_foods", name="POHA A"),
            "sports: the same name": change("sports", name="FOOTBALL"),
            "effort must be light": change("sports", effort="extreme"),
            "Chess isn't in the list": change("football_sessions", sport="Chess"),
        }
        for message, file in bad_files.items():
            for path in ("/data/check", "/data/import"):
                answer = self.client.post(path, json={"file": file, **({"replace": True} if "import" in path else {})})
                self.assertEqual(answer.status_code, 400, message)
                self.assertIn(message, answer.json()["detail"])
        self.assertEqual(self.client.post("/data/import", json={"file": "text"}).status_code, 422)
        self.assertEqual(self.get_data(), before)

    def test_an_error_halfway_an_import_changes_nothing(self):
        file = self.client.get("/data").json()
        self.client.post("/todos", json={"text": "Later", "date": TODAY})
        before = self.get_data()
        self.break_table("workout_sets", "INSERT")
        answer = self.client.post("/data/import", json={"file": file, "replace": True})
        self.assertEqual((answer.status_code, "nothing changed" in answer.json()["detail"]), (400, True))
        self.assertEqual(self.get_data(), before)

    # ---------- The new column ----------

    def test_height_is_added_to_an_old_table(self):
        with self.test_engine.begin() as connection:
            connection.execute(text("ALTER TABLE settings DROP COLUMN height_cm"))
        add_new_columns(self.test_engine)
        add_new_columns(self.test_engine)  # the second time it does nothing
        self.assertEqual(self.client.get("/settings").json(), {"weight_kg": 68.4, "height_cm": None})


if __name__ == "__main__":
    unittest.main()
