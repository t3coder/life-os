import os
from datetime import date, datetime, time, timezone
from typing import Literal

import httpx
from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from sqlalchemy import func, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from database import engine
from food_lookup import LookupFailed, look_up_food
from models import (
    Assignment,
    Base,
    DailyTask,
    FootballSession,
    FunItem,
    Meal,
    NewsArticle,
    Settings,
    SleepLog,
    StudySession,
    Subject,
    Targets,
    Todo,
    Workout,
    WorkoutSet,
)

# Create any tables from models.py that don't exist in the database yet
Base.metadata.create_all(bind=engine)

# Where the job market news comes from, and what to search for
GNEWS_URL = "https://gnews.io/api/v4/search"
NEWS_QUERY = "(hiring OR layoffs OR placements) AND software AND India"

# How hard football is on the body (its "MET"), used to estimate calories.
# The numbers are from the 2024 Adult Compendium of Physical Activities
MATCH_MET = 9.5
TRAINING_MET = 7

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------- Schemas: the shape of the data coming in and going out ----------

# What the user sends to create an assignment (only title is required)
class AssignmentCreate(BaseModel):
    title: str
    subject: str | None = None
    due_date: date | None = None
    done: bool = False
    estimated_minutes: int | None = None
    actual_minutes: int | None = None


# What the user sends to update an assignment (every field can be left out).
# title and done have no "| None", so they can be left out but not set to null.
class AssignmentUpdate(BaseModel):
    title: str = None
    subject: str | None = None
    due_date: date | None = None
    done: bool = None
    estimated_minutes: int | None = None
    actual_minutes: int | None = None


# What the API sends back
class AssignmentOut(BaseModel):
    id: int
    title: str
    subject: str | None
    due_date: date | None
    done: bool | None
    estimated_minutes: int | None
    actual_minutes: int | None


# What the user sends to start a study session (only subject is required)
class StudySessionStart(BaseModel):
    subject: str
    topic: str | None = None
    planned_minutes: int | None = None


# What the API sends back for a study session
class StudySessionOut(BaseModel):
    id: int
    subject: str
    topic: str | None
    planned_minutes: int | None
    actual_minutes: int | None
    started_at: datetime
    ended_at: datetime | None


# What the API sends back for a news article
class NewsArticleOut(BaseModel):
    id: int
    title: str
    description: str | None
    url: str
    source: str | None
    published_at: datetime
    fetched_at: datetime


# The schemas below have a field called "date", the same name as Python's date type.
# This second name for the type stops the two from getting mixed up
DateType = date


# What the user sends to log a workout (weight and notes are optional)
class WorkoutCreate(BaseModel):
    date: DateType
    exercise: str
    sets: int
    reps: int
    weight_kg: float | None = None
    notes: str | None = None


# What the user sends to update a workout (every field can be left out)
class WorkoutUpdate(BaseModel):
    date: DateType = None
    exercise: str = None
    sets: int = None
    reps: int = None
    weight_kg: float | None = None
    notes: str | None = None


# What the API sends back for a workout
class WorkoutOut(BaseModel):
    id: int
    date: DateType
    exercise: str
    sets: int
    reps: int
    weight_kg: float | None
    notes: str | None


# Football: what the user sends to add, what they send to update, and what comes back
class FootballCreate(BaseModel):
    date: DateType
    type: str
    minutes: int
    goals: int = 0
    assists: int = 0
    notes: str | None = None


class FootballUpdate(BaseModel):
    date: DateType = None
    type: str = None
    minutes: int = None
    goals: int = None
    assists: int = None
    notes: str | None = None


class FootballOut(BaseModel):
    id: int
    date: DateType
    type: str
    minutes: int
    goals: int
    assists: int
    notes: str | None
    calories_burned: int | None  # an estimate. Empty until you save your weight


# Food: add, update, and what comes back
class MealCreate(BaseModel):
    date: DateType
    meal_type: str
    description: str
    calories: int | None = None
    protein_g: float | None = None


class MealUpdate(BaseModel):
    date: DateType = None
    meal_type: str = None
    description: str = None
    calories: int | None = None
    protein_g: float | None = None


class MealOut(BaseModel):
    id: int
    date: DateType
    meal_type: str
    description: str
    calories: int | None
    protein_g: float | None


# Food lookup: the text you typed, and the numbers that were found
class FoodLookup(BaseModel):
    text: str = Field(min_length=1, max_length=300)


class FoundFood(BaseModel):
    name: str
    grams: int
    calories: int
    protein_g: float
    usda_name: str  # the food in the USDA database that the numbers come from


class FoodLookupOut(BaseModel):
    calories: int
    protein_g: float
    items: list[FoundFood]


# Sleep: add, update, and what comes back.
# The user doesn't send "hours", because the backend works it out.
# ge=1 means "at least 1" and le=5 means "at most 5"
class SleepCreate(BaseModel):
    date: DateType
    bed_time: time
    wake_time: time
    quality: int = Field(ge=1, le=5)
    notes: str | None = None


class SleepUpdate(BaseModel):
    date: DateType = None
    bed_time: time = None
    wake_time: time = None
    quality: int = Field(default=None, ge=1, le=5)
    notes: str | None = None


class SleepOut(BaseModel):
    id: int
    date: DateType
    bed_time: time
    wake_time: time
    hours: float
    quality: int
    notes: str | None


# Subjects: add, and what comes back
class SubjectCreate(BaseModel):
    name: str
    exam_date: DateType | None = None


class SubjectOut(BaseModel):
    id: int
    name: str
    exam_date: DateType | None


# Settings: update, and what comes back
class SettingsUpdate(BaseModel):
    weight_kg: float | None = Field(default=None, ge=30, le=200)


class SettingsOut(BaseModel):
    weight_kg: float | None


# Daily targets: update, and what comes back. Every target can be left empty
class TargetsUpdate(BaseModel):
    study_minutes: int | None = Field(default=None, ge=1, le=1440)
    protein_g: int | None = Field(default=None, ge=1, le=500)
    calories: int | None = Field(default=None, ge=500, le=10000)
    sleep_hours: float | None = Field(default=None, ge=1, le=16)


class TargetsOut(BaseModel):
    study_minutes: int | None
    protein_g: int | None
    calories: int | None
    sleep_hours: float | None


# Top 3 for the day: add, update, and what comes back
class TaskCreate(BaseModel):
    date: DateType
    title: str
    done: bool = False


class TaskUpdate(BaseModel):
    title: str = None
    done: bool = None


class TaskOut(BaseModel):
    id: int
    date: DateType
    title: str
    done: bool


# Movies and games: add, update, and what comes back.
# Literal means: only these words are allowed
class FunItemCreate(BaseModel):
    title: str
    kind: Literal["movie", "game"]
    status: Literal["want", "playing", "done"] = "want"
    minutes: int = Field(ge=1, le=600)
    mood: str | None = None
    rating: int | None = Field(default=None, ge=1, le=5)
    progress: int = Field(default=0, ge=0, le=100)


class FunItemUpdate(BaseModel):
    title: str = None
    status: Literal["want", "playing", "done"] = None
    minutes: int = Field(default=None, ge=1, le=600)
    mood: str | None = None
    rating: int | None = Field(default=None, ge=1, le=5)
    progress: int = Field(default=None, ge=0, le=100)


class FunItemOut(BaseModel):
    id: int
    title: str
    kind: str
    status: str
    minutes: int
    mood: str | None
    rating: int | None
    progress: int


# To-do list: add, tick off, and what comes back
class TodoCreate(BaseModel):
    text: str
    date: DateType
    done: bool = False


class TodoUpdate(BaseModel):
    done: bool


class TodoOut(BaseModel):
    id: int
    text: str
    done: bool
    date: DateType
    created_at: datetime


# Gym sets: add, and what comes back. The backend fills in set_number and created_at
class WorkoutSetCreate(BaseModel):
    workout_date: DateType
    exercise: str
    reps: int = Field(ge=1, le=1000)
    weight_kg: float | None = Field(default=None, ge=0, le=1000)


class WorkoutSetOut(BaseModel):
    id: int
    workout_date: DateType
    exercise: str
    set_number: int
    reps: int
    weight_kg: float | None
    created_at: datetime


# ---------- Database session ----------

# Opens a session for one request, then closes it when the request is finished
def get_db():
    with Session(engine) as db:
        yield db


# ---------- Routes ----------

@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/db-check")
def db_check():
    try:
        with engine.connect() as connection:
            result = connection.execute(text("SELECT 1")).scalar()
    except SQLAlchemyError:
        raise HTTPException(status_code=503, detail="Could not connect to the database")
    return {"database": "ok", "result": result}


@app.get("/assignments", response_model=list[AssignmentOut])
def list_assignments(db: Session = Depends(get_db)):
    # Earliest due date first. If two dates match, the older assignment comes first
    return db.query(Assignment).order_by(Assignment.due_date, Assignment.id).all()


@app.post("/assignments", response_model=AssignmentOut, status_code=201)
def create_assignment(data: AssignmentCreate, db: Session = Depends(get_db)):
    assignment = Assignment(**data.model_dump())
    db.add(assignment)
    db.commit()
    db.refresh(assignment)  # get the new id from the database
    return assignment


@app.patch("/assignments/{id}", response_model=AssignmentOut)
def update_assignment(id: int, data: AssignmentUpdate, db: Session = Depends(get_db)):
    assignment = db.get(Assignment, id)
    if assignment is None:
        raise HTTPException(status_code=404, detail="Assignment not found")

    # exclude_unset=True means: only change the fields the user actually sent
    for field, value in data.model_dump(exclude_unset=True).items():
        setattr(assignment, field, value)

    db.commit()
    db.refresh(assignment)
    return assignment


@app.delete("/assignments/{id}", status_code=204)
def delete_assignment(id: int, db: Session = Depends(get_db)):
    assignment = db.get(Assignment, id)
    if assignment is None:
        raise HTTPException(status_code=404, detail="Assignment not found")

    db.delete(assignment)
    db.commit()


@app.get("/study-sessions", response_model=list[StudySessionOut])
def list_study_sessions(db: Session = Depends(get_db)):
    # Newest first
    return db.query(StudySession).order_by(StudySession.started_at.desc()).all()


@app.post("/study-sessions/start", response_model=StudySessionOut, status_code=201)
def start_study_session(data: StudySessionStart, db: Session = Depends(get_db)):
    # Only one session can run at a time. No ended_at means it is still running
    running = db.query(StudySession).filter(StudySession.ended_at.is_(None)).first()
    if running is not None:
        raise HTTPException(status_code=409, detail="A study session is already running")

    study_session = StudySession(**data.model_dump(), started_at=datetime.now(timezone.utc))
    db.add(study_session)
    db.commit()
    db.refresh(study_session)
    return study_session


@app.patch("/study-sessions/{id}/end", response_model=StudySessionOut)
def end_study_session(id: int, db: Session = Depends(get_db)):
    study_session = db.get(StudySession, id)
    if study_session is None:
        raise HTTPException(status_code=404, detail="Study session not found")
    if study_session.ended_at is not None:
        raise HTTPException(status_code=409, detail="This study session has already ended")

    study_session.ended_at = datetime.now(timezone.utc)
    time_spent = study_session.ended_at - study_session.started_at
    study_session.actual_minutes = round(time_spent.total_seconds() / 60)

    db.commit()
    db.refresh(study_session)
    return study_session


@app.get("/news", response_model=list[NewsArticleOut])
def list_news(db: Session = Depends(get_db)):
    # The 30 latest articles, newest first
    return db.query(NewsArticle).order_by(NewsArticle.published_at.desc()).limit(30).all()


@app.post("/news/refresh")
def refresh_news(db: Session = Depends(get_db)):
    # database.py already loaded .env, so the key can be read from here
    api_key = os.getenv("GNEWS_API_KEY")
    if not api_key:
        raise HTTPException(status_code=503, detail="GNEWS_API_KEY is missing. Add it to backend/.env")

    # 1. Ask GNews for articles. The key goes in a header so it never appears in a url
    try:
        response = httpx.get(
            GNEWS_URL,
            params={"q": NEWS_QUERY, "lang": "en", "max": 10, "sortby": "publishedAt"},
            headers={"X-Api-Key": api_key},
            timeout=15,
        )
    except httpx.HTTPError:
        raise HTTPException(status_code=502, detail="Could not reach GNews. Check your internet")

    if response.status_code != 200:
        raise HTTPException(
            status_code=502,
            detail=f"GNews said no (error {response.status_code}). Check your API key and daily limit",
        )

    # 2. Turn each GNews article into a row for our table
    now = datetime.now(timezone.utc)
    rows = [
        {
            "title": article["title"],
            "description": article["description"],
            "url": article["url"],
            "source": article["source"]["name"],
            "published_at": datetime.fromisoformat(article["publishedAt"]),
            "fetched_at": now,
        }
        for article in response.json()["articles"]
    ]
    if not rows:
        return {"added": 0}

    # 3. Save them. If a url is already in the table, that article is skipped.
    # "returning" gives back the id of each article that was really added
    new_ids = db.scalars(
        insert(NewsArticle)
        .values(rows)
        .on_conflict_do_nothing(index_elements=["url"])
        .returning(NewsArticle.id)
    ).all()
    db.commit()
    return {"added": len(new_ids)}


@app.get("/workouts", response_model=list[WorkoutOut])
def list_workouts(db: Session = Depends(get_db)):
    # Newest date first. On the same day, the one logged last comes first
    return db.query(Workout).order_by(Workout.date.desc(), Workout.id.desc()).all()


@app.post("/workouts", response_model=WorkoutOut, status_code=201)
def create_workout(data: WorkoutCreate, db: Session = Depends(get_db)):
    workout = Workout(**data.model_dump())
    db.add(workout)
    db.commit()
    db.refresh(workout)
    return workout


@app.patch("/workouts/{id}", response_model=WorkoutOut)
def update_workout(id: int, data: WorkoutUpdate, db: Session = Depends(get_db)):
    workout = db.get(Workout, id)
    if workout is None:
        raise HTTPException(status_code=404, detail="Workout not found")

    # Only change the fields the user actually sent
    for field, value in data.model_dump(exclude_unset=True).items():
        setattr(workout, field, value)

    db.commit()
    db.refresh(workout)
    return workout


@app.delete("/workouts/{id}", status_code=204)
def delete_workout(id: int, db: Session = Depends(get_db)):
    workout = db.get(Workout, id)
    if workout is None:
        raise HTTPException(status_code=404, detail="Workout not found")

    db.delete(workout)
    db.commit()


# ---------- Football ----------

# Works out the calories for one session: MET x weight x hours, rounded to the nearest 5
def add_calories(football_session, db):
    settings = db.get(Settings, 1)
    if settings is None or settings.weight_kg is None:
        football_session.calories_burned = None
    else:
        met = MATCH_MET if football_session.type == "match" else TRAINING_MET
        calories = met * settings.weight_kg * football_session.minutes / 60
        football_session.calories_burned = round(calories / 5) * 5
    return football_session


@app.get("/football", response_model=list[FootballOut])
def list_football_sessions(db: Session = Depends(get_db)):
    sessions = db.query(FootballSession).order_by(FootballSession.date.desc(), FootballSession.id.desc()).all()
    return [add_calories(football_session, db) for football_session in sessions]


@app.post("/football", response_model=FootballOut, status_code=201)
def create_football_session(data: FootballCreate, db: Session = Depends(get_db)):
    football_session = FootballSession(**data.model_dump())
    db.add(football_session)
    db.commit()
    db.refresh(football_session)
    return add_calories(football_session, db)


@app.patch("/football/{id}", response_model=FootballOut)
def update_football_session(id: int, data: FootballUpdate, db: Session = Depends(get_db)):
    football_session = db.get(FootballSession, id)
    if football_session is None:
        raise HTTPException(status_code=404, detail="Football session not found")

    for field, value in data.model_dump(exclude_unset=True).items():
        setattr(football_session, field, value)

    db.commit()
    db.refresh(football_session)
    return add_calories(football_session, db)


@app.delete("/football/{id}", status_code=204)
def delete_football_session(id: int, db: Session = Depends(get_db)):
    football_session = db.get(FootballSession, id)
    if football_session is None:
        raise HTTPException(status_code=404, detail="Football session not found")

    db.delete(football_session)
    db.commit()


# ---------- Food ----------

# Finds the calories and protein for a text like "100g rice". It doesn't save anything
@app.post("/food-lookup", response_model=FoodLookupOut)
def find_food(data: FoodLookup):
    try:
        return look_up_food(data.text)
    except LookupFailed as problem:
        raise HTTPException(status_code=502, detail=str(problem))


@app.get("/meals", response_model=list[MealOut])
def list_meals(db: Session = Depends(get_db)):
    return db.query(Meal).order_by(Meal.date.desc(), Meal.id.desc()).all()


@app.post("/meals", response_model=MealOut, status_code=201)
def create_meal(data: MealCreate, db: Session = Depends(get_db)):
    meal = Meal(**data.model_dump())
    db.add(meal)
    db.commit()
    db.refresh(meal)
    return meal


@app.patch("/meals/{id}", response_model=MealOut)
def update_meal(id: int, data: MealUpdate, db: Session = Depends(get_db)):
    meal = db.get(Meal, id)
    if meal is None:
        raise HTTPException(status_code=404, detail="Meal not found")

    for field, value in data.model_dump(exclude_unset=True).items():
        setattr(meal, field, value)

    db.commit()
    db.refresh(meal)
    return meal


@app.delete("/meals/{id}", status_code=204)
def delete_meal(id: int, db: Session = Depends(get_db)):
    meal = db.get(Meal, id)
    if meal is None:
        raise HTTPException(status_code=404, detail="Meal not found")

    db.delete(meal)
    db.commit()


# ---------- Sleep ----------

# Works out the hours between going to bed and waking up
def get_sleep_hours(bed_time, wake_time):
    bed_minutes = bed_time.hour * 60 + bed_time.minute
    wake_minutes = wake_time.hour * 60 + wake_time.minute
    # % (24 * 60) handles midnight: 23:00 to 07:00 becomes 8 hours, not -16
    minutes_asleep = (wake_minutes - bed_minutes) % (24 * 60)
    return round(minutes_asleep / 60, 2)


@app.get("/sleep", response_model=list[SleepOut])
def list_sleep_logs(db: Session = Depends(get_db)):
    return db.query(SleepLog).order_by(SleepLog.date.desc(), SleepLog.id.desc()).all()


@app.post("/sleep", response_model=SleepOut, status_code=201)
def create_sleep_log(data: SleepCreate, db: Session = Depends(get_db)):
    hours = get_sleep_hours(data.bed_time, data.wake_time)
    sleep_log = SleepLog(**data.model_dump(), hours=hours)
    db.add(sleep_log)
    db.commit()
    db.refresh(sleep_log)
    return sleep_log


@app.patch("/sleep/{id}", response_model=SleepOut)
def update_sleep_log(id: int, data: SleepUpdate, db: Session = Depends(get_db)):
    sleep_log = db.get(SleepLog, id)
    if sleep_log is None:
        raise HTTPException(status_code=404, detail="Sleep log not found")

    for field, value in data.model_dump(exclude_unset=True).items():
        setattr(sleep_log, field, value)

    # The times may have changed, so work out the hours again
    sleep_log.hours = get_sleep_hours(sleep_log.bed_time, sleep_log.wake_time)

    db.commit()
    db.refresh(sleep_log)
    return sleep_log


@app.delete("/sleep/{id}", status_code=204)
def delete_sleep_log(id: int, db: Session = Depends(get_db)):
    sleep_log = db.get(SleepLog, id)
    if sleep_log is None:
        raise HTTPException(status_code=404, detail="Sleep log not found")

    db.delete(sleep_log)
    db.commit()


# ---------- Subjects ----------

@app.get("/subjects", response_model=list[SubjectOut])
def list_subjects(db: Session = Depends(get_db)):
    # The soonest exam first. Subjects with no exam date come last
    return db.query(Subject).order_by(Subject.exam_date.nulls_last(), Subject.name).all()


@app.post("/subjects", response_model=SubjectOut, status_code=201)
def create_subject(data: SubjectCreate, db: Session = Depends(get_db)):
    name = data.name.strip()
    if not name:
        raise HTTPException(status_code=422, detail="Type a subject name")

    # Compare in small letters, so "dbms" and "DBMS" count as the same subject
    same_name = db.query(Subject).filter(func.lower(Subject.name) == name.lower()).first()
    if same_name is not None:
        raise HTTPException(status_code=409, detail=f"{same_name.name} is already in your subjects")

    subject = Subject(name=name, exam_date=data.exam_date)
    db.add(subject)
    db.commit()
    db.refresh(subject)
    return subject


@app.delete("/subjects/{id}", status_code=204)
def delete_subject(id: int, db: Session = Depends(get_db)):
    subject = db.get(Subject, id)
    if subject is None:
        raise HTTPException(status_code=404, detail="Subject not found")

    # Study sessions and assignments keep the subject's name as text, so they don't change
    db.delete(subject)
    db.commit()


# ---------- Settings ----------

# The settings table has one row with id 1. Until you save something there is no row yet
@app.get("/settings", response_model=SettingsOut)
def read_settings(db: Session = Depends(get_db)):
    return db.get(Settings, 1) or Settings(id=1)


@app.patch("/settings", response_model=SettingsOut)
def update_settings(data: SettingsUpdate, db: Session = Depends(get_db)):
    settings = db.get(Settings, 1)
    if settings is None:
        settings = Settings(id=1)
        db.add(settings)

    for field, value in data.model_dump(exclude_unset=True).items():
        setattr(settings, field, value)

    db.commit()
    db.refresh(settings)
    return settings


# ---------- Daily targets ----------

# One row with id 1, the same way as settings
@app.get("/targets", response_model=TargetsOut)
def read_targets(db: Session = Depends(get_db)):
    return db.get(Targets, 1) or Targets(id=1)


@app.patch("/targets", response_model=TargetsOut)
def update_targets(data: TargetsUpdate, db: Session = Depends(get_db)):
    targets = db.get(Targets, 1)
    if targets is None:
        targets = Targets(id=1)
        db.add(targets)

    for field, value in data.model_dump(exclude_unset=True).items():
        setattr(targets, field, value)

    db.commit()
    db.refresh(targets)
    return targets


# ---------- Top 3 for the day ----------

@app.get("/tasks", response_model=list[TaskOut])
def list_tasks(db: Session = Depends(get_db)):
    # The newest day first, and inside a day the order you typed them
    return db.query(DailyTask).order_by(DailyTask.date.desc(), DailyTask.id).all()


@app.post("/tasks", response_model=TaskOut, status_code=201)
def create_task(data: TaskCreate, db: Session = Depends(get_db)):
    # Only three a day, so you have to pick what matters
    count = db.query(DailyTask).filter(DailyTask.date == data.date).count()
    if count >= 3:
        raise HTTPException(status_code=409, detail="You already have 3 for this day")

    task = DailyTask(**data.model_dump())
    db.add(task)
    db.commit()
    db.refresh(task)
    return task


@app.patch("/tasks/{id}", response_model=TaskOut)
def update_task(id: int, data: TaskUpdate, db: Session = Depends(get_db)):
    task = db.get(DailyTask, id)
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found")

    for field, value in data.model_dump(exclude_unset=True).items():
        setattr(task, field, value)

    db.commit()
    db.refresh(task)
    return task


@app.delete("/tasks/{id}", status_code=204)
def delete_task(id: int, db: Session = Depends(get_db)):
    task = db.get(DailyTask, id)
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found")

    db.delete(task)
    db.commit()


# ---------- Movies and games ----------

@app.get("/fun", response_model=list[FunItemOut])
def list_fun_items(db: Session = Depends(get_db)):
    return db.query(FunItem).order_by(FunItem.id).all()


@app.post("/fun", response_model=FunItemOut, status_code=201)
def create_fun_item(data: FunItemCreate, db: Session = Depends(get_db)):
    same_title = db.query(FunItem).filter(
        FunItem.kind == data.kind, func.lower(FunItem.title) == data.title.strip().lower()
    ).first()
    if same_title is not None:
        raise HTTPException(status_code=409, detail=f"{same_title.title} is already on your list")

    item = FunItem(**data.model_dump())
    db.add(item)
    db.commit()
    db.refresh(item)
    return item


@app.patch("/fun/{id}", response_model=FunItemOut)
def update_fun_item(id: int, data: FunItemUpdate, db: Session = Depends(get_db)):
    item = db.get(FunItem, id)
    if item is None:
        raise HTTPException(status_code=404, detail="Movie or game not found")

    for field, value in data.model_dump(exclude_unset=True).items():
        setattr(item, field, value)

    db.commit()
    db.refresh(item)
    return item


@app.delete("/fun/{id}", status_code=204)
def delete_fun_item(id: int, db: Session = Depends(get_db)):
    item = db.get(FunItem, id)
    if item is None:
        raise HTTPException(status_code=404, detail="Movie or game not found")

    db.delete(item)
    db.commit()


# ---------- To-do list ----------

@app.get("/todos", response_model=list[TodoOut])
def list_todos(db: Session = Depends(get_db)):
    # The oldest day first, and inside a day the order you typed them
    return db.query(Todo).order_by(Todo.date, Todo.id).all()


@app.post("/todos", response_model=TodoOut, status_code=201)
def create_todo(data: TodoCreate, db: Session = Depends(get_db)):
    todo = Todo(**data.model_dump(), created_at=datetime.now(timezone.utc))
    db.add(todo)
    db.commit()
    db.refresh(todo)
    return todo


@app.patch("/todos/{id}", response_model=TodoOut)
def update_todo(id: int, data: TodoUpdate, db: Session = Depends(get_db)):
    todo = db.get(Todo, id)
    if todo is None:
        raise HTTPException(status_code=404, detail="To-do not found")

    todo.done = data.done
    db.commit()
    db.refresh(todo)
    return todo


@app.delete("/todos/{id}", status_code=204)
def delete_todo(id: int, db: Session = Depends(get_db)):
    todo = db.get(Todo, id)
    if todo is None:
        raise HTTPException(status_code=404, detail="To-do not found")

    db.delete(todo)
    db.commit()


# ---------- Gym, set by set ----------

# All the sets of one exercise on one day. "squat" and "Squat" count as the same exercise
def find_sets(db, workout_date, exercise):
    return db.query(WorkoutSet).filter(
        WorkoutSet.workout_date == workout_date,
        func.lower(WorkoutSet.exercise) == exercise.lower(),
    )


@app.get("/workout-sets", response_model=list[WorkoutSetOut])
def list_workout_sets(db: Session = Depends(get_db)):
    # The newest day first, and inside a day the set you did last comes first
    return db.query(WorkoutSet).order_by(WorkoutSet.workout_date.desc(), WorkoutSet.id.desc()).all()


@app.post("/workout-sets", response_model=WorkoutSetOut, status_code=201)
def create_workout_set(data: WorkoutSetCreate, db: Session = Depends(get_db)):
    exercise = data.exercise.strip()
    if not exercise:
        raise HTTPException(status_code=422, detail="Pick an exercise first")

    workout_set = WorkoutSet(
        workout_date=data.workout_date,
        exercise=exercise,
        set_number=find_sets(db, data.workout_date, exercise).count() + 1,
        reps=data.reps,
        weight_kg=data.weight_kg,
        created_at=datetime.now(timezone.utc),
    )
    db.add(workout_set)
    db.commit()
    db.refresh(workout_set)
    return workout_set


@app.delete("/workout-sets/{id}", status_code=204)
def delete_workout_set(id: int, db: Session = Depends(get_db)):
    workout_set = db.get(WorkoutSet, id)
    if workout_set is None:
        raise HTTPException(status_code=404, detail="Set not found")

    # The sets after this one move up, so the numbers stay 1, 2, 3
    later_sets = find_sets(db, workout_set.workout_date, workout_set.exercise).filter(
        WorkoutSet.set_number > workout_set.set_number
    )
    for later_set in later_sets:
        later_set.set_number -= 1

    db.delete(workout_set)
    db.commit()
