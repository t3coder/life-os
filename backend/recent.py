# The pages only show the last weeks. So they ask for "/meals/recent", which is small,
# and only when you click "Show more" for "/meals", which is everything

from datetime import date, datetime, time, timedelta

from sqlalchemy import func

from models import WorkoutSet

DAYS = 30
ROWS = 50  # if you logged less than this in 30 days, it goes further back


# The first day that still counts as recent. None if there is so little that everything does
def find_first_day(column, db):
    row = db.query(column).order_by(column.desc()).offset(ROWS - 1).first()
    if row is None:
        return None
    day = row[0].astimezone().date() if isinstance(row[0], datetime) else row[0]
    return min(day, date.today() - timedelta(days=DAYS))


# Splits a list in two: the recent part, and how many older ones there are.
# column is the one with the day. The rows that fit "always" are recent, however old they are
def get_recent(query, column, db, always=None):
    start = find_first_day(column, db)
    if start is None:
        return {"items": query.all(), "older": 0}
    if column.type.python_type is datetime:
        start = datetime.combine(start, time.min).astimezone()  # midnight
    is_recent = column >= start
    if always is not None:
        is_recent = is_recent | always
    items = query.filter(is_recent).all()
    total = query.order_by(None).count()  # counting is much faster without sorting first
    return {"items": items, "older": total - len(items)}


# The gym also looks further back: for "Last time", the names of the exercises and the heaviest weight.
# So this adds a few things about the older sets, without sending all of them
def get_recent_sets(query, db):
    recent = get_recent(query, WorkoutSet.workout_date, db)
    recent |= {"older_days": [], "last_sets": [], "heaviest_kg": db.query(func.max(WorkoutSet.weight_kg)).scalar()}
    if recent["older"] == 0:
        return recent

    is_older = WorkoutSet.workout_date < recent["items"][-1].workout_date
    days = db.query(WorkoutSet.workout_date).filter(is_older).distinct()
    recent["older_days"] = [day for (day,) in days.order_by(WorkoutSet.workout_date.desc())]

    # Of every exercise: the sets of the last day before the recent ones
    name = func.lower(WorkoutSet.exercise)
    last = (
        db.query(name.label("name"), func.max(WorkoutSet.workout_date).label("day"))
        .filter(is_older).group_by(name).subquery()
    )
    recent["last_sets"] = query.join(last, (name == last.c.name) & (WorkoutSet.workout_date == last.c.day)).all()
    return recent
