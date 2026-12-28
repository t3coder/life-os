import os
from datetime import date, datetime, time, timezone

import httpx
from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from database import engine
from models import (
    Assignment,
    Base,
    FootballSession,
    Meal,
    NewsArticle,
    SleepLog,
    StudySession,
    Workout,
)

# Create any tables from models.py that don't exist in the database yet
Base.metadata.create_all(bind=engine)

# Where the job market news comes from, and what to search for
GNEWS_URL = "https://gnews.io/api/v4/search"
NEWS_QUERY = "(hiring OR layoffs OR placements) AND software AND India"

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

@app.get("/football", response_model=list[FootballOut])
def list_football_sessions(db: Session = Depends(get_db)):
    return db.query(FootballSession).order_by(FootballSession.date.desc(), FootballSession.id.desc()).all()


@app.post("/football", response_model=FootballOut, status_code=201)
def create_football_session(data: FootballCreate, db: Session = Depends(get_db)):
    football_session = FootballSession(**data.model_dump())
    db.add(football_session)
    db.commit()
    db.refresh(football_session)
    return football_session


@app.patch("/football/{id}", response_model=FootballOut)
def update_football_session(id: int, data: FootballUpdate, db: Session = Depends(get_db)):
    football_session = db.get(FootballSession, id)
    if football_session is None:
        raise HTTPException(status_code=404, detail="Football session not found")

    for field, value in data.model_dump(exclude_unset=True).items():
        setattr(football_session, field, value)

    db.commit()
    db.refresh(football_session)
    return football_session


@app.delete("/football/{id}", status_code=204)
def delete_football_session(id: int, db: Session = Depends(get_db)):
    football_session = db.get(FootballSession, id)
    if football_session is None:
        raise HTTPException(status_code=404, detail="Football session not found")

    db.delete(football_session)
    db.commit()


# ---------- Food ----------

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
