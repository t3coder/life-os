from sqlalchemy import Column, Integer, String, Date, DateTime, Boolean, Float, Time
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


class FootballSession(Base):
    __tablename__ = "football_sessions"

    id = Column(Integer, primary_key=True)
    date = Column(Date, nullable=False)
    type = Column(String, nullable=False)  # for example "training" or "match"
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


class SleepLog(Base):
    __tablename__ = "sleep_logs"

    id = Column(Integer, primary_key=True)
    date = Column(Date, nullable=False)  # the day you woke up
    bed_time = Column(Time, nullable=False)
    wake_time = Column(Time, nullable=False)
    hours = Column(Float, nullable=False)  # worked out by the backend
    quality = Column(Integer, nullable=False)  # 1 (bad) to 5 (great)
    notes = Column(String)
