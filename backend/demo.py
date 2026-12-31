# The made-up data of a demo account. Everything is counted back from today, so it always looks fresh

from datetime import datetime, time, timedelta, timezone

from models import (
    Assignment,
    DailyTask,
    FootballSession,
    FunItem,
    Meal,
    Settings,
    SleepLog,
    Sport,
    StudySession,
    Subject,
    Targets,
    Todo,
    WorkoutSet,
)

# For each day back: what was eaten, as (meal, food, calories, protein)
MEALS = [
    [("breakfast", "2 idli and sambar", 260, 9), ("lunch", "Dal, rice and curd", 610, 22)],
    [("breakfast", "Poha", 270, 6), ("lunch", "Rajma chawal", 640, 21), ("dinner", "Paneer 100 g, 3 roti", 595, 27)],
    [("lunch", "Veg biryani", 720, 18), ("snack", "Whey with milk", 240, 31), ("dinner", "Soya chunks curry", 430, 38)],
    [("breakfast", "3 eggs and toast", 340, 22), ("lunch", "Curd rice", 410, 12), ("dinner", "Paneer wrap", 520, 29)],
    [("lunch", "Chole and rice", 680, 24), ("dinner", "Dal khichdi", 450, 16)],
    [("breakfast", "Masala dosa", 390, 8), ("lunch", "Chicken and rice", 650, 42), ("dinner", "2 roti and dal", 380, 15)],
    [("lunch", "Paneer bhurji and 2 roti", 480, 28), ("dinner", "Dosa and sambar", 480, 14)],
]
# (days back, exercise, kg, the reps of each set)
WORKOUTS = [
    (0, "Bench press", 60, [8, 8, 7]), (0, "Cable fly", 15, [12, 12, 10]),
    (2, "Squat", 80, [6, 6, 6, 5]), (2, "Leg press", 140, [12, 12, 10]),
    (4, "Barbell row", 50, [8, 8, 8]), (4, "Pull up", None, [8, 7, 6]),
    (6, "Bench press", 57.5, [8, 8, 8]), (9, "Squat", 77.5, [6, 6, 6]),
]
# (went to bed, woke up, how good it was)
NIGHTS = [("23:40", "07:05", 4), ("00:50", "07:30", 3), ("23:30", "07:00", 4), ("01:20", "07:10", 2),
          ("23:50", "07:20", 4), ("00:10", "08:00", 5), ("23:55", "06:50", 3)]
# (days back, subject, topic, minutes)
STUDY = [(0, "DBMS", "Joins", 50), (1, "Networks", "TCP", 75), (1, "DSA", "Arrays", 40), (2, "DBMS", "Normal forms", 90),
         (3, "DSA", "Two pointers", 60), (5, "Networks", "Subnets", 45), (6, "DBMS", "SQL", 80)]
FUN = [("Interstellar", "movie", 169, "mind-bending", "done", 5, 0), ("Inception", "movie", 148, "mind-bending", "want", None, 0),
       ("3 Idiots", "movie", 170, "funny", "want", None, 0), ("Moneyball", "movie", 133, "football", "want", None, 0),
       ("Minecraft", "game", 60, "chill", "playing", None, 35), ("Portal 2", "game", 60, "mind-bending", "want", None, 0)]


def get_hours(bed, wake):
    return round(((wake.hour * 60 + wake.minute - bed.hour * 60 - bed.minute) % (24 * 60)) / 60, 2)


# db is the UserSession of the demo, so all of this belongs to that one visitor. today is the date of the visitor
def fill_demo(db, today):
    now = datetime.now(timezone.utc)

    def day(back):
        return today - timedelta(days=back)

    db.add(Settings(weight_kg=70, height_cm=176))
    db.add(Targets(study_minutes=120, protein_g=120, calories=2300, sleep_hours=7.5))
    db.add(Sport(name="Badminton", effort="medium", has_goals=False))
    db.add_all(Subject(name=name, exam_date=day(-days)) for name, days in (("DBMS", 12), ("Networks", 19), ("DSA", 33)))
    db.add_all([
        Assignment(title="DBMS lab record", subject="DBMS", due_date=day(-1)),
        Assignment(title="Networks problem set", subject="Networks", due_date=day(-4)),
        Assignment(title="DSA quiz", subject="DSA", due_date=day(2), done=True),
    ])
    db.add_all([
        DailyTask(date=today, title="Finish the DBMS lab", done=True),
        DailyTask(date=today, title="Solve 2 array questions"),
        DailyTask(date=today, title="Gym at 6"),
        Todo(text="Buy milk", date=today, created_at=now),
        Todo(text="Call home", date=today, created_at=now),
    ])
    for back, meals in enumerate(MEALS):
        db.add_all(
            Meal(date=day(back), meal_type=kind, description=food, calories=calories, protein_g=protein)
            for kind, food, calories, protein in meals
        )
    for back, exercise, weight, sets in sorted(WORKOUTS, key=lambda workout: -workout[0]):  # the oldest first
        db.add_all(
            WorkoutSet(workout_date=day(back), exercise=exercise, set_number=n, reps=reps, weight_kg=weight, created_at=now)
            for n, reps in enumerate(sets, 1)
        )
    for back, (bed, wake, quality) in enumerate(NIGHTS):
        bed, wake = time.fromisoformat(bed), time.fromisoformat(wake)
        db.add(SleepLog(date=day(back), bed_time=bed, wake_time=wake, hours=get_hours(bed, wake), quality=quality))
    for back, subject, topic, minutes in STUDY:
        # Counted back from this moment, so it is the right day in every country
        start = now - timedelta(days=back, minutes=minutes + 10)
        db.add(StudySession(subject=subject, topic=topic, actual_minutes=minutes, started_at=start,
                            ended_at=start + timedelta(minutes=minutes)))
    db.add_all([
        FootballSession(date=day(1), sport="Football", type="training", minutes=90, goals=0, assists=0),
        FootballSession(date=day(3), sport="Badminton", type="other", minutes=45, goals=0, assists=0),
        FootballSession(date=day(5), sport="Football", type="match", minutes=60, goals=1, assists=1, notes="Won 3-1"),
    ])
    db.add_all(
        FunItem(title=title, kind=kind, minutes=minutes, mood=mood, status=status, rating=rating, progress=progress)
        for title, kind, minutes, mood, status, rating, progress in FUN
    )
