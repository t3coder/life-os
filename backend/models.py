from sqlalchemy import Column, Integer, String, Date, DateTime, Boolean, Float, Index, Time, func
from sqlalchemy.orm import declarative_base

Base = declarative_base()

class Assignment(Base):
    __tablename__ = "assignments"

    id = Column(Integer, primary_key=True)
    title = Column(String, nullable=False)
    subject = Column(String)
    due_date = Column(Date)
    done = Column(Boolean, default=False)
    estimated_minutes = Column(Integer)
    actual_minutes = Column(Integer)


class StudySession(Base):
    __tablename__ = "study_sessions"

    id = Column(Integer, primary_key=True)
    subject = Column(String, nullable=False)
    topic = Column(String)
    planned_minutes = Column(Integer)
    actual_minutes = Column(Integer)
    started_at = Column(DateTime(timezone=True), nullable=False)
    ended_at = Column(DateTime(timezone=True))  # empty while the session is running


class NewsArticle(Base):
    __tablename__ = "news_articles"

    id = Column(Integer, primary_key=True)
    title = Column(String, nullable=False)
    description = Column(String)
    url = Column(String, unique=True, nullable=False)  # unique: no two rows can share a url
    source = Column(String)
    published_at = Column(DateTime(timezone=True), nullable=False)
    fetched_at = Column(DateTime(timezone=True), nullable=False)


class Workout(Base):
    __tablename__ = "workouts"

    id = Column(Integer, primary_key=True)
    date = Column(Date, nullable=False)
    exercise = Column(String, nullable=False)
    sets = Column(Integer, nullable=False)
    reps = Column(Integer, nullable=False)
    weight_kg = Column(Float)  # Float allows decimals like 22.5. Empty means no weight used
    notes = Column(String)


class Sport(Base):
    __tablename__ = "sports"

    id = Column(Integer, primary_key=True)
    name = Column(String, unique=True, nullable=False)
    effort = Column(String, nullable=False)  # "light", "medium" or "hard", for the calories
    has_goals = Column(Boolean, nullable=False, default=False)

    # "Tennis" and "tennis" are the same sport
    __table_args__ = (Index("sports_name_small_letters", func.lower(name), unique=True),)


# The sessions of every sport. The name is from when there was only football
class FootballSession(Base):
    __tablename__ = "football_sessions"

    id = Column(Integer, primary_key=True)
    # The name of the sport. Newer than the table, see add_new_columns in database.py
    sport = Column(String, nullable=False, default="Football", server_default="Football")
    date = Column(Date, nullable=False)
    type = Column(String, nullable=False)  # "training", "match" or "other". Always "other" if it isn't football
    minutes = Column(Integer, nullable=False)
    goals = Column(Integer, nullable=False)
    assists = Column(Integer, nullable=False)
    notes = Column(String)


class Meal(Base):
    __tablename__ = "meals"

    id = Column(Integer, primary_key=True)
    date = Column(Date, nullable=False)
    meal_type = Column(String, nullable=False)  # for example "breakfast" or "lunch"
    description = Column(String, nullable=False)
    calories = Column(Integer)
    protein_g = Column(Float)


# The calories and protein that you corrected yourself. They come before every other number
class MyFood(Base):
    __tablename__ = "my_foods"

    id = Column(Integer, primary_key=True)
    name = Column(String, unique=True, nullable=False)
    grams = Column(Float)  # the numbers are for this many grams. Empty: for one serving
    calories = Column(Integer, nullable=False)
    protein_g = Column(Float)

    __table_args__ = (Index("my_foods_name_small_letters", func.lower(name), unique=True),)


class SleepLog(Base):
    __tablename__ = "sleep_logs"

    id = Column(Integer, primary_key=True)
    date = Column(Date, nullable=False)  # the day you woke up
    bed_time = Column(Time, nullable=False)
    wake_time = Column(Time, nullable=False)
    hours = Column(Float, nullable=False)  # worked out by the backend
    quality = Column(Integer, nullable=False)  # 1 (bad) to 5 (great)
    notes = Column(String)


class Subject(Base):
    __tablename__ = "subjects"

    id = Column(Integer, primary_key=True)
    name = Column(String, unique=True, nullable=False)
    exam_date = Column(Date)  # empty if there is no exam


class Settings(Base):
    __tablename__ = "settings"

    id = Column(Integer, primary_key=True)  # there is only ever one row, with id 1
    weight_kg = Column(Float)
    height_cm = Column(Float)  # newer than the table, see add_new_columns in database.py


class Targets(Base):
    __tablename__ = "targets"

    id = Column(Integer, primary_key=True)  # one row, like settings
    study_minutes = Column(Integer)
    protein_g = Column(Integer)
    calories = Column(Integer)
    sleep_hours = Column(Float)


class DailyTask(Base):
    __tablename__ = "daily_tasks"

    id = Column(Integer, primary_key=True)
    date = Column(Date, nullable=False)  # the day this task is for
    title = Column(String, nullable=False)
    done = Column(Boolean, nullable=False, default=False)


class FunItem(Base):
    __tablename__ = "fun_items"

    id = Column(Integer, primary_key=True)
    title = Column(String, nullable=False)
    kind = Column(String, nullable=False)  # "movie" or "game"
    status = Column(String, nullable=False, default="want")  # "want", "playing" or "done"
    minutes = Column(Integer, nullable=False)  # how long the movie is, or how long you play in one go
    mood = Column(String)  # for example "funny" or "mind-bending"
    rating = Column(Integer)  # 1 to 5 stars, once you have finished it
    progress = Column(Integer, nullable=False, default=0)  # for games: 0 to 100 percent


class Todo(Base):
    __tablename__ = "todos"

    id = Column(Integer, primary_key=True)
    text = Column(String, nullable=False)
    done = Column(Boolean, nullable=False, default=False)
    date = Column(Date, nullable=False)  # the day you want to do it
    created_at = Column(DateTime(timezone=True), nullable=False)


# One row for each set you do. The older "workouts" table has one row for a whole exercise
class WorkoutSet(Base):
    __tablename__ = "workout_sets"

    id = Column(Integer, primary_key=True)
    workout_date = Column(Date, nullable=False)
    exercise = Column(String, nullable=False)
    set_number = Column(Integer, nullable=False)  # 1, 2, 3... counted by the backend
    reps = Column(Integer, nullable=False)
    weight_kg = Column(Float)  # empty means no weight used
    created_at = Column(DateTime(timezone=True), nullable=False)
