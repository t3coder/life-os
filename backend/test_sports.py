# Tests for the sports. Run them in the backend folder, with the venv on:
#
#   python -m unittest
#
# Nothing real is used here. The test for the old football rows runs on "lifeos_test" (see test_backup.py)

import unittest

from sqlalchemy import text
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from test_assistant import TODAY, AssistantTest, PretendApp  # first, because it switches to the pretend database
from test_backup import open_test_database, refuse_real_database
from database import add_new_columns, add_users
from models import Base, FootballSession, Sport
from accounts import UserSession, get_owned_tables
from sports import add_football


class SportsTest(PretendApp):
    def setUp(self):
        super().setUp()
        self.add_football()
        self.client.patch("/settings", json={"weight_kg": 60})

    def add_football(self):
        with UserSession(self.engine, 1) as db:
            add_football(db)
            db.commit()

    def add_sport(self, name, effort="medium", has_goals=False):
        return self.client.post("/sports", json={"name": name, "effort": effort, "has_goals": has_goals})

    def play(self, sport, **more):
        return self.client.post("/football", json={"date": TODAY, "sport": sport, "minutes": 60, **more})

    def names(self):
        return [sport["name"] for sport in self.client.get("/sports").json()]

    # ---------- The list of sports ----------

    def test_football_is_there_once(self):
        self.add_football()
        self.assertEqual(self.names(), ["Football"])
        self.assertTrue(self.client.get("/sports").json()[0]["has_goals"])

    def test_new_sport(self):
        answer = self.add_sport(" Badminton ", "hard")
        self.assertEqual((answer.status_code, answer.json()["name"]), (201, "Badminton"))
        self.assertEqual(self.names(), ["Football", "Badminton"])

    def test_capital_letters_do_not_matter(self):
        self.add_sport("Badminton")
        answer = self.add_sport("BADMINTON")
        self.assertEqual((answer.status_code, answer.json()["detail"]), (409, "Badminton is already in your sports"))
        self.assertEqual(self.play("badminton").json()["sport"], "Badminton")

    def test_a_sport_that_is_not_right(self):
        self.assertEqual(self.add_sport("  ").status_code, 409)
        self.assertEqual(self.add_sport("Tennis", "extreme").status_code, 422)
        self.assertEqual(self.play("Tennis").json()["detail"], "Tennis isn't in your sports. Add it first")

    def test_a_sport_with_sessions_cannot_be_removed(self):
        sport = self.add_sport("Badminton").json()
        session = self.play("Badminton").json()
        answer = self.client.delete(f"/sports/{sport['id']}")
        self.assertEqual(answer.status_code, 409)
        self.assertEqual(
            answer.json()["detail"], "Badminton has 1 session, so it can't be removed. Remove the sessions first"
        )
        self.client.delete(f"/football/{session['id']}")
        self.assertEqual(self.client.delete(f"/sports/{sport['id']}").status_code, 204)
        self.assertEqual(self.names(), ["Football"])
        self.assertEqual(self.client.delete("/sports/1").status_code, 409)  # Football always stays

    # ---------- Sessions ----------

    def test_calories_for_each_effort(self):
        for name, effort, calories in (("Yoga", "light", 240), ("Tennis", "medium", 420), ("Squash", "hard", 570)):
            self.add_sport(name, effort)
            self.assertEqual(self.play(name).json()["calories_burned"], calories, effort)
        self.assertEqual(self.play("Football", type="match").json()["calories_burned"], 570)
        self.assertEqual(self.play("Football", type="training").json()["calories_burned"], 420)

    def test_goals_only_for_sports_that_have_them(self):
        self.add_sport("Badminton")
        self.add_sport("Hockey", has_goals=True)
        session = self.play("Badminton", goals=3, assists=2, type="match").json()
        self.assertEqual((session["goals"], session["assists"], session["type"]), (0, 0, "other"))
        self.assertEqual(self.play("Hockey", goals=3).json()["goals"], 3)

        changed = self.client.patch(f"/football/{session['id']}", json={"goals": 5, "minutes": 30}).json()
        self.assertEqual((changed["goals"], changed["minutes"]), (0, 30))

    def test_old_links_still_mean_football(self):
        self.add_sport("Badminton")
        self.play("Badminton")
        answer = self.client.post("/football", json={"date": TODAY, "type": "match", "minutes": 90, "goals": 1})
        self.assertEqual((answer.status_code, answer.json()["sport"], answer.json()["type"]), (201, "Football", "match"))
        self.assertEqual(len(self.client.get("/football").json()), 2)
        self.assertEqual(len(self.client.get("/football?sport=badminton").json()), 1)


# What the chat may do with sports. "send" comes from AssistantTest
class SportsChatTest(PretendApp):
    send = AssistantTest.send

    def setUp(self):
        super().setUp()
        with UserSession(self.engine, 1) as db:
            add_football(db)
            db.commit()

    def action(self, sport="badminton", **more):
        data = {"date": TODAY, "sport": sport, "effort": "medium", "has_goals": False, "type": "other",
                "minutes": 40, "goals": 0, "assists": 0, "notes": None, **more}
        return {"reply": "", "actions": [{"type": "sport", "data": data}]}

    def test_a_sport_from_my_list(self):
        self.client.post("/sports", json={"name": "Badminton"})
        answer = self.send(self.action(), "played badminton for 40 minutes").json()
        self.assertEqual(answer["reply"], "Added Badminton, 40m.")
        answer = self.send(self.action("Football", type="match"), "played a match for 40 minutes").json()
        self.assertEqual(answer["reply"], "Added Football match, 40m.")

    def test_a_new_sport_is_only_added_after_a_yes(self):
        message = "played badminton for 40 minutes"
        question = self.send(self.action(), message).json()
        self.assertEqual(question["added"], [])
        self.assertIn("Badminton isn't in your sports yet. Should I add it", question["reply"])
        self.assertEqual((self.count(Sport), self.count(FootballSession)), (1, 0))

        history = [{"role": "user", "text": message}, {"role": "assistant", "text": question["reply"]}]
        self.send(self.action(), "no thanks", history)
        self.assertEqual((self.count(Sport), self.count(FootballSession)), (1, 0))

        answer = self.send(self.action(), "yes", history).json()
        self.assertEqual(answer["reply"], "Badminton is in your sports now. Added Badminton, 40m.")
        self.assertEqual((self.count(Sport), self.count(FootballSession)), (2, 1))


# The football rows from before there were other sports
class OldFootballTest(unittest.TestCase):
    def test_old_rows_are_kept(self):
        try:
            engine = open_test_database()
            refuse_real_database(engine)
        except (OperationalError, KeyError):
            raise unittest.SkipTest("PostgreSQL isn't running, so this test can't run")
        self.addCleanup(engine.dispose)
        Base.metadata.drop_all(engine)
        with engine.begin() as connection:  # the table the way it was
            connection.execute(text(
                "CREATE TABLE football_sessions (id SERIAL PRIMARY KEY, date DATE NOT NULL, type VARCHAR NOT NULL, "
                "minutes INTEGER NOT NULL, goals INTEGER NOT NULL, assists INTEGER NOT NULL, notes VARCHAR)"
            ))
            for goals in range(3):
                connection.execute(text(
                    "INSERT INTO football_sessions (date, type, minutes, goals, assists) "
                    "VALUES ('2026-12-01', 'match', 90, :goals, 1)"
                ), {"goals": goals})

        for _ in range(2):  # the second time it does nothing
            Base.metadata.create_all(engine)
            add_new_columns(engine)
            add_users(engine, get_owned_tables())
        with Session(engine) as db:
            rows = db.query(FootballSession).order_by(FootballSession.id).all()
            self.assertEqual([(row.sport, row.type, row.minutes, row.goals) for row in rows],
                             [("Football", "match", 90, goals) for goals in range(3)])


# Only used for "send" above, so its own tests don't run twice
del AssistantTest

if __name__ == "__main__":
    unittest.main()
