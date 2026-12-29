import os
from datetime import date, datetime, time, timedelta, timezone
from typing import Annotated, Literal

import httpx
from fastapi import Body, Depends, FastAPI, HTTPException, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from sqlalchemy import func, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import DataError, SQLAlchemyError
from sqlalchemy.orm import Session

from assistant import AssistantFailed, answer_message, give_tip, is_groq_connected
from backup import BackupFailed, check_file, export_data, import_data, reset_data
from database import add_new_columns, engine
from food_lookup import LookupFailed, get_my_foods, look_up_food, save_my_food
from models import (
    Assignment,
    Base,
    DailyTask,
    FootballSession,
    FunItem,
    Meal,
    MyFood,
    NewsArticle,
    Settings,
    SleepLog,
    Sport,
    StudySession,
    Subject,
    Targets,
    Todo,
    Workout,
    WorkoutSet,
)
from recent import get_recent, get_recent_sets
from speaker import MOST_LETTERS, Speaker, say_aloud
from sports import (
    SportProblem,
    add_calories,
    add_first_sport,
    add_sport,
    fit_to_sport,
    remove_sport,
)
from voice import FILE_NAMES, MOST_BYTES, write_down

# Create any tables from models.py that don't exist in the database yet
Base.metadata.create_all(bind=engine)
add_new_columns(engine)
add_first_sport(engine)

# Where the job market news comes from, and what to search for
GNEWS_URL = "https://gnews.io/api/v4/search"
NEWS_QUERY = "(hiring OR layoffs OR placements) AND software AND India"

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    # Only this computer: 5173 is "npm run dev" and 4173 is "npm run preview"
    allow_origins=["http://localhost:5173", "http://localhost:4173"],
    allow_methods=["*"],
    allow_headers=["*"],
)


# A number that is too big for the database, or letters it can't store. Say so, instead of "Internal Server Error"
@app.exception_handler(DataError)
def handle_data_error(request: Request, error: DataError):
    return JSONResponse(status_code=422, content={"detail": "The database can't save that. Please check what you typed"})
# Big answers are sent as a zip, and the browser unpacks them by itself
app.add_middleware(GZipMiddleware, minimum_size=5000, compresslevel=4)


# ---------- Schemas: the shape of the data coming in and going out ----------

# What a text or a number may be. The boxes on the page have the same limits
Name = Annotated[str, Field(min_length=1, max_length=300, pattern=r"\S")]  # \S: not only spaces
Note = Annotated[str, Field(max_length=5000)]
Minutes = Annotated[int, Field(ge=1, le=600)]
Goals = Annotated[int, Field(ge=0, le=100)]
Sets = Annotated[int, Field(ge=1, le=100)]
Reps = Annotated[int, Field(ge=1, le=1000)]
Kilos = Annotated[float, Field(ge=0, le=1000)]
Calories = Annotated[int, Field(ge=0, le=10000)]
Protein = Annotated[float, Field(ge=0, le=1000)]


# What the user sends to create an assignment (only title is required)
class AssignmentCreate(BaseModel):
    title: Name
    subject: str | None = None
    due_date: date | None = None
    done: bool = False
    estimated_minutes: int | None = None
    actual_minutes: int | None = None


# What the user sends to update an assignment (every field can be left out).
# title and done have no "| None", so they can be left out but not set to null.
class AssignmentUpdate(BaseModel):
    title: Name = None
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
    subject: Name
    topic: str | None = None
    planned_minutes: Minutes | None = None


# Study time that you did without the timer
class StudyCreate(BaseModel):
    date: date
    subject: str = Field(min_length=1, pattern=r"\S")
    topic: str | None = None
    minutes: int = Field(ge=1, le=960)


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
    exercise: Name
    sets: Sets
    reps: Reps
    weight_kg: Kilos | None = None
    notes: Note | None = None


# What the user sends to update a workout (every field can be left out)
class WorkoutUpdate(BaseModel):
    date: DateType = None
    exercise: Name = None
    sets: Sets = None
    reps: Reps = None
    weight_kg: Kilos | None = None
    notes: Note | None = None


# What the API sends back for a workout
class WorkoutOut(BaseModel):
    id: int
    date: DateType
    exercise: str
    sets: int
    reps: int
    weight_kg: float | None
    notes: str | None


# Your sports: add, and what comes back
class SportCreate(BaseModel):
    name: str = Field(max_length=24)
    effort: Literal["light", "medium", "hard"] = "medium"
    has_goals: bool = False


class SportOut(BaseModel):
    id: int
    name: str
    effort: str
    has_goals: bool


# Sessions of any sport: add, update, and what comes back. Without a sport it is football, like before
class SessionCreate(BaseModel):
    sport: str = "Football"
    date: DateType
    type: str = "other"  # training or match, only for football
    minutes: Minutes
    goals: Goals = 0
    assists: Goals = 0
    notes: Note | None = None


class SessionUpdate(BaseModel):
    sport: str = None
    date: DateType = None
    type: str = None
    minutes: Minutes = None
    goals: Goals = None
    assists: Goals = None
    notes: Note | None = None


class SessionOut(BaseModel):
    id: int
    sport: str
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
    meal_type: Name
    description: Name
    calories: Calories | None = None
    protein_g: Protein | None = None


class MealUpdate(BaseModel):
    date: DateType = None
    meal_type: Name = None
    description: Name = None
    calories: Calories | None = None
    protein_g: Protein | None = None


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
    grams: int | None  # empty if your own food has no weight
    calories: int | None
    protein_g: float | None
    source: Literal["mine", "dishes", "usda"] | None  # where the numbers come from
    usda_name: str | None
    calories_per_gram: float | None  # so the page can change the grams
    protein_per_gram: float | None


# If it isn't sure, a food has choices and no numbers
class FoundOrChoices(FoundFood):
    choices: list[FoundFood]


class FoodLookupOut(BaseModel):
    calories: int | None  # empty while there is something to choose
    protein_g: float | None
    items: list[FoundOrChoices]
    save_as: str | None  # the name for "Save for next time", if the text is one food


# Your own numbers for a food
class MyFoodCreate(BaseModel):
    name: str = Field(min_length=1, max_length=300, pattern=r"\S")
    grams: float | None = Field(default=None, gt=0, le=5000)
    calories: float = Field(ge=0, le=10000)
    protein_g: float | None = Field(default=None, ge=0, le=1000)


class MyFoodOut(BaseModel):
    id: int
    name: str
    grams: float | None
    calories: int
    protein_g: float | None


# Sleep: add, update, and what comes back.
# The user doesn't send "hours", because the backend works it out.
# ge=1 means "at least 1" and le=5 means "at most 5"
class SleepCreate(BaseModel):
    date: DateType
    bed_time: time
    wake_time: time
    quality: int = Field(ge=1, le=5)
    notes: Note | None = None


class SleepUpdate(BaseModel):
    date: DateType = None
    bed_time: time = None
    wake_time: time = None
    quality: int = Field(default=None, ge=1, le=5)
    notes: Note | None = None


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
    height_cm: float | None = Field(default=None, ge=80, le=250)


class SettingsOut(BaseModel):
    weight_kg: float | None
    height_cm: float | None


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
    title: Name
    done: bool = False


class TaskUpdate(BaseModel):
    title: Name = None
    done: bool = None


class TaskOut(BaseModel):
    id: int
    date: DateType
    title: str
    done: bool


# Movies and games: add, update, and what comes back.
# Literal means: only these words are allowed
class FunItemCreate(BaseModel):
    title: Name
    kind: Literal["movie", "game"]
    status: Literal["want", "playing", "done"] = "want"
    minutes: int = Field(ge=1, le=600)
    mood: str | None = None
    rating: int | None = Field(default=None, ge=1, le=5)
    progress: int = Field(default=0, ge=0, le=100)


class FunItemUpdate(BaseModel):
    title: Name = None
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
    text: Name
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
    exercise: Name
    reps: Reps
    weight_kg: Kilos | None = None
    set_number: int | None = Field(default=None, ge=1)  # only Undo sends this, to put a set back in its place


class WorkoutSetOut(BaseModel):
    id: int
    workout_date: DateType
    exercise: str
    set_number: int
    reps: int
    weight_kg: float | None
    created_at: datetime


# The AI chat: your message with the last few before it, and what comes back
class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    text: str = Field(max_length=1000)


class AssistantMessage(BaseModel):
    message: str = Field(min_length=1, max_length=1000)
    history: list[ChatMessage] = Field(default=[], max_length=6)
    voice: bool = False  # true if you said it with the mic, so some words can be wrong


class AddedItem(BaseModel):
    type: str  # one of the names in ASSISTANT_ACTIONS, for example "meal"
    id: int
    label: str


class AssistantOut(BaseModel):
    reply: str
    added: list[AddedItem]
    changed: list[str] = []  # other things that are different now, like "timer" when it stopped


# What comes back for a recording
class TranscribeOut(BaseModel):
    text: str  # empty if it wasn't clear what you said


# The last weeks of a list, and how many older ones there are (see recent.py).
# Recent[MealOut] means that the items are meals
class Recent[Item](BaseModel):
    items: list[Item]
    older: int


class RecentSets(Recent[WorkoutSetOut]):
    older_days: list[DateType]  # every day you trained before that
    last_sets: list[WorkoutSetOut]  # what you did the last time before that, for each exercise
    heaviest_kg: float | None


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


# Newest first
def find_study_sessions(db):
    return db.query(StudySession).order_by(StudySession.started_at.desc())


@app.get("/study-sessions", response_model=list[StudySessionOut])
def list_study_sessions(db: Session = Depends(get_db)):
    return find_study_sessions(db).all()


@app.get("/study-sessions/recent", response_model=Recent[StudySessionOut])
def list_recent_study_sessions(db: Session = Depends(get_db)):
    is_running = StudySession.ended_at.is_(None)
    return get_recent(find_study_sessions(db), StudySession.started_at, db, always=is_running)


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


# Saves study time that is already over. It looks the same as a session of the timer
@app.post("/study-sessions", response_model=StudySessionOut, status_code=201)
def log_study(data: StudyCreate, db: Session = Depends(get_db)):
    now = datetime.now().astimezone()
    length = timedelta(minutes=data.minutes)
    if data.date > now.date():
        raise HTTPException(status_code=422, detail="That day is still to come")
    if data.date == now.date():
        # It ended just now. But it must start today, because that is the day it counts for
        midnight = now.replace(hour=0, minute=0, second=0, microsecond=0)
        started_at = max(now - length, midnight)
    else:
        started_at = datetime.combine(data.date, time(8)).astimezone()

    study_session = StudySession(
        subject=data.subject.strip(),
        topic=data.topic,
        actual_minutes=data.minutes,
        started_at=started_at.astimezone(timezone.utc),
        ended_at=(started_at + length).astimezone(timezone.utc),
    )
    db.add(study_session)
    db.commit()
    db.refresh(study_session)
    return study_session


# Ends the session that is running, for when you don't know its id. The AI chat uses it
def stop_study_session(db: Session):
    running = db.query(StudySession).filter(StudySession.ended_at.is_(None)).first()
    if running is None:
        raise HTTPException(status_code=404, detail="The focus timer isn't running")
    return end_study_session(running.id, db)


@app.delete("/study-sessions/{id}", status_code=204)
def delete_study_session(id: int, db: Session = Depends(get_db)):
    study_session = db.get(StudySession, id)
    if study_session is None:
        raise HTTPException(status_code=404, detail="Study session not found")
    db.delete(study_session)
    db.commit()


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


# ---------- Sports ----------

@app.get("/sports", response_model=list[SportOut])
def list_sports(db: Session = Depends(get_db)):
    return db.query(Sport).order_by(Sport.id).all()  # Football first, then the way you added them


@app.post("/sports", response_model=SportOut, status_code=201)
def create_sport(data: SportCreate, db: Session = Depends(get_db)):
    try:
        return add_sport(data.name, data.effort, data.has_goals, db)
    except SportProblem as problem:
        raise HTTPException(status_code=409, detail=str(problem))


@app.delete("/sports/{id}", status_code=204)
def delete_sport(id: int, db: Session = Depends(get_db)):
    sport = db.get(Sport, id)
    if sport is None:
        raise HTTPException(status_code=404, detail="Sport not found")
    try:
        remove_sport(sport, db)
    except SportProblem as problem:
        raise HTTPException(status_code=409, detail=str(problem))


# The sessions of every sport. The address is still /football, so old links keep working

# Fits the session to its sport, saves it, and works out the calories
def save_session(session, db):
    try:
        fit_to_sport(session, db)
    except SportProblem as problem:
        raise HTTPException(status_code=422, detail=str(problem))
    db.add(session)
    db.commit()
    db.refresh(session)
    return add_calories([session], db)[0]


# /football gives every session, and /football?sport=Badminton only those of one sport
@app.get("/football", response_model=list[SessionOut])
def list_sessions(sport: str | None = None, db: Session = Depends(get_db)):
    sessions = db.query(FootballSession).order_by(FootballSession.date.desc(), FootballSession.id.desc())
    if sport is not None:
        sessions = sessions.filter(func.lower(FootballSession.sport) == sport.lower())
    return add_calories(sessions.all(), db)


@app.post("/football", response_model=SessionOut, status_code=201)
def create_session(data: SessionCreate, db: Session = Depends(get_db)):
    return save_session(FootballSession(**data.model_dump()), db)


@app.patch("/football/{id}", response_model=SessionOut)
def update_session(id: int, data: SessionUpdate, db: Session = Depends(get_db)):
    session = db.get(FootballSession, id)
    if session is None:
        raise HTTPException(status_code=404, detail="Session not found")

    for field, value in data.model_dump(exclude_unset=True).items():
        setattr(session, field, value)
    return save_session(session, db)


@app.delete("/football/{id}", status_code=204)
def delete_session(id: int, db: Session = Depends(get_db)):
    session = db.get(FootballSession, id)
    if session is None:
        raise HTTPException(status_code=404, detail="Session not found")

    db.delete(session)
    db.commit()


# ---------- Food ----------

# Finds the calories and protein for a text like "100g rice". It doesn't save anything
@app.post("/food-lookup", response_model=FoodLookupOut)
def find_food(data: FoodLookup, db: Session = Depends(get_db)):
    try:
        return look_up_food(data.text, db)
    except LookupFailed as problem:
        raise HTTPException(status_code=502, detail=str(problem))


@app.get("/my-foods", response_model=list[MyFoodOut])
def list_my_foods(db: Session = Depends(get_db)):
    return get_my_foods(db)


# Saving the same name again replaces the old numbers
@app.post("/my-foods", response_model=MyFoodOut, status_code=201)
def create_my_food(data: MyFoodCreate, db: Session = Depends(get_db)):
    return save_my_food(data.name, data.grams, data.calories, data.protein_g, db)


@app.delete("/my-foods/{id}", status_code=204)
def delete_my_food(id: int, db: Session = Depends(get_db)):
    my_food = db.get(MyFood, id)
    if my_food is None:
        raise HTTPException(status_code=404, detail="Food not found")

    db.delete(my_food)
    db.commit()


def find_meals(db):
    return db.query(Meal).order_by(Meal.date.desc(), Meal.id.desc())


@app.get("/meals", response_model=list[MealOut])
def list_meals(db: Session = Depends(get_db)):
    return find_meals(db).all()


@app.get("/meals/recent", response_model=Recent[MealOut])
def list_recent_meals(db: Session = Depends(get_db)):
    return get_recent(find_meals(db), Meal.date, db)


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
    if bed_minutes == wake_minutes:
        raise HTTPException(status_code=422, detail="You went to bed and woke up at the same time. Please check the times")
    # % (24 * 60) handles midnight: 23:00 to 07:00 becomes 8 hours, not -16
    minutes_asleep = (wake_minutes - bed_minutes) % (24 * 60)
    return round(minutes_asleep / 60, 2)


def find_sleep_logs(db):
    return db.query(SleepLog).order_by(SleepLog.date.desc(), SleepLog.id.desc())


@app.get("/sleep", response_model=list[SleepOut])
def list_sleep_logs(db: Session = Depends(get_db)):
    return find_sleep_logs(db).all()


@app.get("/sleep/recent", response_model=Recent[SleepOut])
def list_recent_sleep_logs(db: Session = Depends(get_db)):
    return get_recent(find_sleep_logs(db), SleepLog.date, db)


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

# The newest day first, and inside a day the order you typed them
def find_tasks(db):
    return db.query(DailyTask).order_by(DailyTask.date.desc(), DailyTask.id)


@app.get("/tasks", response_model=list[TaskOut])
def list_tasks(db: Session = Depends(get_db)):
    return find_tasks(db).all()


@app.get("/tasks/recent", response_model=Recent[TaskOut])
def list_recent_tasks(db: Session = Depends(get_db)):
    return get_recent(find_tasks(db), DailyTask.date, db)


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

# The oldest day first, and inside a day the order you typed them
def find_todos(db):
    return db.query(Todo).order_by(Todo.date, Todo.id)


@app.get("/todos", response_model=list[TodoOut])
def list_todos(db: Session = Depends(get_db)):
    return find_todos(db).all()


@app.get("/todos/recent", response_model=Recent[TodoOut])
def list_recent_todos(db: Session = Depends(get_db)):
    return get_recent(find_todos(db), Todo.date, db, always=Todo.done.is_(False))  # unfinished ones stay on the page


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


# The newest day first, and inside a day the set you did last comes first
def find_workout_sets(db):
    return db.query(WorkoutSet).order_by(WorkoutSet.workout_date.desc(), WorkoutSet.id.desc())


@app.get("/workout-sets", response_model=list[WorkoutSetOut])
def list_workout_sets(db: Session = Depends(get_db)):
    return find_workout_sets(db).all()


@app.get("/workout-sets/recent", response_model=RecentSets)
def list_recent_workout_sets(db: Session = Depends(get_db)):
    return get_recent_sets(find_workout_sets(db), db)


@app.post("/workout-sets", response_model=WorkoutSetOut, status_code=201)
def create_workout_set(data: WorkoutSetCreate, db: Session = Depends(get_db)):
    exercise = data.exercise.strip()
    if not exercise:
        raise HTTPException(status_code=422, detail="Pick an exercise first")

    others = find_sets(db, data.workout_date, exercise)
    set_number = others.count() + 1
    if data.set_number and data.set_number < set_number:
        # Undo puts a set back between the others, so the later ones move down again
        set_number = data.set_number
        for later_set in others.filter(WorkoutSet.set_number >= set_number):
            later_set.set_number += 1

    workout_set = WorkoutSet(
        workout_date=data.workout_date,
        exercise=exercise,
        set_number=set_number,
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


# ---------- AI chat ----------

# Everything the assistant may do: the schema that checks it, and the function that saves it.
# These are the same ones the forms use. There is nothing here to change or delete things
ASSISTANT_ACTIONS = {
    "meal": (MealCreate, create_meal),
    "sleep": (SleepCreate, create_sleep_log),
    "gym_set": (WorkoutSetCreate, create_workout_set),
    "sport": (SessionCreate, create_session),
    "assignment": (AssignmentCreate, create_assignment),
    "todo": (TodoCreate, create_todo),
    "task": (TaskCreate, create_task),
    "fun": (FunItemCreate, create_fun_item),
    "subject": (SubjectCreate, create_subject),
    "study": (StudyCreate, log_study),
    "timer": (StudySessionStart, start_study_session),
    "stop_timer": (None, stop_study_session),  # this one has nothing to check
}


@app.post("/assistant", response_model=AssistantOut, response_model_exclude_unset=True)
def ask_assistant(data: AssistantMessage, db: Session = Depends(get_db)):
    history = [message.model_dump() for message in data.history]
    try:
        return answer_message(data.message, history, db, ASSISTANT_ACTIONS, data.voice)
    except AssistantFailed as problem:
        raise HTTPException(status_code=502, detail=str(problem))


class TipIn(BaseModel):
    part: Literal["today", "study", "gym", "sports", "food", "sleep", "fun"]


@app.post("/tip")
def get_tip(data: TipIn, db: Session = Depends(get_db)):
    try:
        return {"tip": give_tip(data.part, db)}
    except AssistantFailed as problem:
        raise HTTPException(status_code=502, detail=str(problem))


# Reads the recording that the page sends. It is read piece by piece, so a file that is too big
# is refused before all of it is here, and nothing is written to the disk
async def read_sound(request: Request):
    sound = b""
    async for piece in request.stream():
        sound += piece
        if len(sound) > MOST_BYTES:
            raise HTTPException(status_code=413, detail="That recording is too long. Keep it under 5 MB")
    if not sound:
        raise HTTPException(status_code=422, detail="There is no sound in that recording")
    return sound


@app.post("/transcribe", response_model=TranscribeOut)
def transcribe(request: Request, sound: bytes = Depends(read_sound), db: Session = Depends(get_db)):
    # "audio/webm;codecs=opus" is just "audio/webm" for us
    kind = request.headers.get("content-type", "").split(";")[0].strip().lower()
    if kind not in FILE_NAMES:
        raise HTTPException(status_code=415, detail="That is not a sound file I can read")
    try:
        return {"text": write_down(sound, kind, db)}
    except AssistantFailed as problem:
        raise HTTPException(status_code=502, detail=str(problem))


class SpeakIn(BaseModel):
    text: str = Field(min_length=1, max_length=MOST_LETTERS, pattern=r"\S")  # \S: not only spaces
    voice: Speaker


# Reads a text aloud. The answer is a sound, and not JSON like everywhere else
@app.post("/speak", response_class=Response)
def speak(data: SpeakIn):
    try:
        return Response(say_aloud(data.text, data.voice), media_type="audio/wav")
    except AssistantFailed as problem:
        raise HTTPException(status_code=502, detail=str(problem))


# Only yes or no. The key itself never leaves the backend
@app.get("/groq")
def read_groq():
    return {"connected": is_groq_connected()}


# ---------- My data: export, import and reset (see backup.py) ----------

@app.get("/data")
def read_data(db: Session = Depends(get_db)):
    return JSONResponse(export_data(db))  # it is all text and numbers already, so FastAPI doesn't have to check it


# Checks a file and changes nothing
@app.post("/data/check")
def check_data(file: dict = Body(embed=True), db: Session = Depends(get_db)):
    try:
        return check_file(file, db)
    except BackupFailed as problem:
        raise HTTPException(status_code=400, detail=str(problem))


# replace must be true if there is data already, because all of that goes away
@app.post("/data/import")
def replace_data(file: dict = Body(), replace: bool = Body(default=False), db: Session = Depends(get_db)):
    try:
        return {"rows": import_data(file, replace, db)}
    except BackupFailed as problem:
        raise HTTPException(status_code=400, detail=str(problem))


# word must be RESET. part is "everything", or one of PARTS in backup.py
@app.post("/data/reset")
def delete_data(word: str = Body(), part: str = Body(), db: Session = Depends(get_db)):
    try:
        return {"deleted": reset_data(word, part, db)}
    except BackupFailed as problem:
        raise HTTPException(status_code=400, detail=str(problem))
