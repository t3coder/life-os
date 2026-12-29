# Your sports, and the calories of a session. main.py, assistant.py and backup.py use it

from sqlalchemy import func
from sqlalchemy.orm import Session

from models import FootballSession, Settings, Sport

FOOTBALL = "Football"  # the first sport. It has matches and training, and it always stays

# How hard something is on the body (its "MET"), used to estimate the calories.
# The numbers are from the 2024 Adult Compendium of Physical Activities
MATCH_MET = 9.5
TRAINING_MET = 7
EFFORT_MET = {"light": 4, "medium": 7, "hard": 9.5}


# Something about a sport isn't right, with a message that the page can show
class SportProblem(Exception):
    pass


# "badminton" also finds "Badminton". None if it isn't in your sports
def find_sport(name, db):
    return db.query(Sport).filter(func.lower(Sport.name) == name.strip().lower()).first()


# Puts Football in the list if it isn't there. It doesn't commit
def add_football(db):
    if find_sport(FOOTBALL, db) is None:
        db.add(Sport(name=FOOTBALL, effort="medium", has_goals=True))


def add_sport(name, effort, has_goals, db):
    name = name.strip()
    if not name:
        raise SportProblem("Type the name of the sport")
    same_name = find_sport(name, db)
    if same_name is not None:
        raise SportProblem(f"{same_name.name} is already in your sports")
    sport = Sport(name=name, effort=effort, has_goals=has_goals)
    db.add(sport)
    db.commit()
    db.refresh(sport)
    return sport


def remove_sport(sport, db):
    if sport.name == FOOTBALL:
        raise SportProblem("Football is the first sport of Tracko, so it always stays")
    count = db.query(FootballSession).filter(FootballSession.sport == sport.name).count()
    if count > 0:
        sessions = "1 session" if count == 1 else f"{count} sessions"
        raise SportProblem(f"{sport.name} has {sessions}, so it can't be removed. Remove the sessions first")
    db.delete(sport)
    db.commit()


# Makes a session fit its sport: goals only if the sport has them, match or training only for football
def fit_to_sport(session, db):
    with db.no_autoflush:
        sport = find_sport(session.sport, db)
    if sport is None:
        raise SportProblem(f"{session.sport.strip() or 'That'} isn't in your sports. Add it first")
    session.sport = sport.name
    if not sport.has_goals:
        session.goals = session.assists = 0
    if sport.name != FOOTBALL:
        session.type = "other"


# Puts calories_burned on every session: MET x weight x hours, rounded to the nearest 5
def add_calories(sessions, db):
    settings = db.get(Settings, 1)
    weight = settings.weight_kg if settings else None
    efforts = {sport.name: sport.effort for sport in db.query(Sport)}
    for session in sessions:
        if session.sport == FOOTBALL:
            met = MATCH_MET if session.type == "match" else TRAINING_MET
        else:
            met = EFFORT_MET[efforts.get(session.sport, "medium")]
        # Empty until you save your weight
        session.calories_burned = None if weight is None else round(met * weight * session.minutes / 60 / 5) * 5
    return sessions


# Runs when the backend starts
def add_first_sport(engine):
    with Session(engine) as db:
        add_football(db)
        db.commit()
