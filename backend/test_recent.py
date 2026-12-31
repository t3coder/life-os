# Tests for the short lists that the pages load first. Run them in the backend folder, with the venv on:
#
#   python -m unittest
#
# Nothing real is used here, everything is added to the pretend database from test_assistant.py

from datetime import date, datetime, time, timedelta

from test_assistant import PretendApp  # first, because it switches to the pretend database
from accounts import UserSession
from models import DailyTask, Meal, SleepLog, StudySession, Todo, WorkoutSet
from recent import DAYS, ROWS


NOW = datetime.now().astimezone()


def days_ago(days):
    return date.today() - timedelta(days=days)


def make_set(days, exercise="Squat", weight_kg=40):
    day = days_ago(days)
    return WorkoutSet(workout_date=day, exercise=exercise, set_number=1, reps=10, weight_kg=weight_kg, created_at=NOW)


def make_todo(days, text, done):
    return Todo(date=days_ago(days), text=text, done=done, created_at=NOW)


def make_night(days):
    return SleepLog(date=days_ago(days), bed_time=time(23), wake_time=time(7), hours=8, quality=4)


def make_study(days):
    start = NOW - timedelta(days=days)
    return StudySession(subject="CN", started_at=start, ended_at=start, actual_minutes=30)


class RecentTest(PretendApp):
    def add(self, rows):
        with UserSession(self.engine, 1) as db:
            db.add_all(rows)
            db.commit()

    def add_meals(self, days):
        self.add(Meal(date=days_ago(n), meal_type="lunch", description="Rice", calories=1) for n in days)

    def get(self, address):
        answer = self.client.get(address)
        self.assertEqual(answer.status_code, 200)
        return answer.json()

    def test_nothing_logged_yet(self):
        for name in ("study-sessions", "tasks", "todos", "meals", "sleep", "workout-sets"):
            answer = self.get(f"/{name}/recent")
            self.assertEqual((answer["items"], answer["older"]), ([], 0), name)

    def test_a_short_list_comes_whole(self):
        self.add_meals(range(0, 400, 20))
        self.assertEqual(self.get("/meals/recent"), {"items": self.get("/meals"), "older": 0})

    def test_a_long_list_stops_after_the_last_weeks(self):
        self.add_meals([n // 3 for n in range(300)])  # 3 a day, for 100 days
        answer = self.get("/meals/recent")
        self.assertEqual({meal["date"] for meal in answer["items"]}, {str(days_ago(n)) for n in range(DAYS + 1)})
        self.assertEqual(len(answer["items"]) + answer["older"], 300)
        self.assertEqual(answer["items"], self.get("/meals")[: len(answer["items"])])  # the same order

    def test_it_goes_further_back_if_you_logged_little(self):
        self.add([make_night(n * 2) for n in range(80)])
        answer = self.get("/sleep/recent")
        self.assertEqual((len(answer["items"]), answer["older"]), (ROWS, 80 - ROWS))

    # A day is never cut in two, or its total would be wrong
    def test_the_oldest_day_is_complete(self):
        self.add_meals([n // 7 * 10 for n in range(140)])  # 7 meals, every 10 days
        answer = self.get("/meals/recent")
        self.assertEqual(len(answer["items"]) % 7, 0)

    def test_old_todos_that_are_not_done_are_always_there(self):
        self.add([make_todo(n, f"New {n}", True) for n in range(60)])
        self.add([make_todo(300, "Old, not done", False), make_todo(300, "Old", True)])
        answer = self.get("/todos/recent")
        names = [todo["text"] for todo in answer["items"]]
        self.assertIn("Old, not done", names)
        self.assertNotIn("Old", names)
        self.assertEqual(len(names) + answer["older"], 62)

    def test_a_timer_that_still_runs_is_always_there(self):
        self.add([make_study(n) for n in range(60)])
        self.add([StudySession(subject="Still running", started_at=NOW - timedelta(days=200))])
        answer = self.get("/study-sessions/recent")
        self.assertIn("Still running", [session["subject"] for session in answer["items"]])
        self.assertEqual(len(answer["items"]) + answer["older"], 61)

    def test_tasks(self):
        self.add([DailyTask(date=days_ago(n), title="Read", done=False) for n in range(70)])
        answer = self.get("/tasks/recent")
        self.assertEqual((len(answer["items"]), answer["older"]), (ROWS, 70 - ROWS))

    # "Last time" and the heaviest weight must be right, also if that was long ago
    def test_the_gym_knows_what_was_before(self):
        self.add([make_set(n) for n in range(60)])
        self.add([
            make_set(90, "Deadlift", 120), make_set(100, "deadlift", 100), make_set(100, "Pull-up", None),
            make_set(100, "Pull-up", None),
        ])
        answer = self.get("/workout-sets/recent")
        self.assertEqual((len(answer["items"]), answer["older"], answer["heaviest_kg"]), (ROWS, 14, 120))
        self.assertEqual(answer["older_days"], [str(days_ago(n)) for n in (*range(50, 60), 90, 100)])
        last = sorted((s["exercise"], s["workout_date"]) for s in answer["last_sets"])
        old = str(days_ago(100))
        self.assertEqual(last, [
            ("Deadlift", str(days_ago(90))), ("Pull-up", old), ("Pull-up", old), ("Squat", str(days_ago(50))),
        ])

    def test_big_answers_are_sent_compressed(self):
        self.add_meals([n // 3 for n in range(300)])
        big = self.client.get("/meals", headers={"Accept-Encoding": "gzip"})
        small = self.client.get("/targets", headers={"Accept-Encoding": "gzip"})
        self.assertEqual(big.headers.get("content-encoding"), "gzip")
        self.assertEqual(len(big.json()), 300)
        self.assertIsNone(small.headers.get("content-encoding"))
