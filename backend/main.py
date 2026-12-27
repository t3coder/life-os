from datetime import date, datetime, timezone

from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from database import engine
from models import Assignment, Base, StudySession

# Create any tables from models.py that don't exist in the database yet
Base.metadata.create_all(bind=engine)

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
