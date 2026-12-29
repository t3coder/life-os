# Export, import and reset of all your data. The Settings page uses it.
#
# Everything here is one transaction: either all of it is saved, or nothing changes at all.
# The tables themselves always stay. Only the rows in them come and go

import math
from datetime import date, datetime, time, timezone

from sqlalchemy import func, select, text
from sqlalchemy.exc import SQLAlchemyError

from models import (
    Assignment,
    Base,
    DailyTask,
    FootballSession,
    FunItem,
    Meal,
    MyFood,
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
from sports import EFFORT_MET, FOOTBALL, add_football

VERSION = 1  # of the file. Make it 2 if the file ever has to look different
WORD = "RESET"  # what you must type before anything is deleted

# What "Reset only one part" can delete. "everything" is every table, also the news
PARTS = {
    "today": [DailyTask, Todo],
    "study": [Assignment, StudySession, Subject],
    "gym": [Workout, WorkoutSet],
    "sports": [FootballSession, Sport],  # Football itself comes back, see reset_data
    "food": [Meal, MyFood],
    "sleep": [SleepLog],
    "fun": [FunItem],
    "targets": [Targets],
    "body": [Settings],  # your weight and height
}


# Newer than the first backups. A file without them is still fine, and they are empty then
NEW_TABLES = [Sport.__tablename__, MyFood.__tablename__]


# The first name of Tracko. It stays in the files, so the backups you made before still work
APP = "LifeOS"


# Something is wrong with the file, the word or the database, with a message that the page can show
class BackupFailed(Exception):
    pass


def get_tables():
    return Base.metadata.sorted_tables


# "sleep_logs" to "sleep logs"
def say_table(table):
    return table.name.replace("_", " ")


# ---------- Export ----------

# Dates and times become text, because JSON has no dates
def write_value(value):
    if isinstance(value, datetime):
        # Always the same time zone, so the file doesn't depend on where the computer is
        return value.astimezone(timezone.utc).isoformat()
    if isinstance(value, (date, time)):
        return value.isoformat()
    return value


def export_data(db):
    return {
        "app": APP,
        "version": VERSION,
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "tables": {
            table.name: [
                {name: write_value(value) for name, value in row.items()}
                for row in db.execute(select(table).order_by(table.c.id)).mappings()
            ]
            for table in get_tables()
        },
    }


# ---------- Checking a file ----------

# What each kind of column wants, in words
WANTED = {int: "a whole number", float: "a number", str: "text", bool: "true or false",
          date: "a date", datetime: "a date with a time", time: "a time"}


# Turns one value from the file into what the database wants. A wrong one gives a ValueError
def read_value(kind, value):
    if kind is bool or kind is str:
        if type(value) is not kind:
            raise ValueError
        if kind is str:
            value.encode()  # half an emoji can't be saved
            if "\x00" in value:
                raise ValueError
        return value
    if kind is int:
        if type(value) is not int or not -(2**31) <= value < 2**31:  # the biggest number that fits
            raise ValueError
        return value
    if kind is float:
        if type(value) not in (int, float) or not math.isfinite(value):
            raise ValueError
        return float(value)

    # A date or a time
    if type(value) is not str:
        raise ValueError
    result = kind.fromisoformat(value)
    if kind is datetime and result.tzinfo is None:
        raise ValueError  # without a time zone we don't know when it was
    return result


def read_row(table, row, place):
    if not isinstance(row, dict):
        raise BackupFailed(f"{place} isn't right")
    for name in row:
        if name not in table.c:
            raise BackupFailed(f"{place} has something that Tracko doesn't know: {str(name)[:40]}")

    values = {}
    for column in table.c:
        value = row.get(column.name)  # a newer column can be missing in an older file
        if value is None:
            if column.server_default is not None and column.name not in row:
                values[column.name] = column.default.arg  # an older file, from before this column
                continue
            if not column.nullable:
                raise BackupFailed(f"{place}: {column.name} is missing")
            values[column.name] = None
            continue
        kind = column.type.python_type
        try:
            values[column.name] = read_value(kind, value)
        except (ValueError, OverflowError):
            raise BackupFailed(f"{place}: {column.name} must be {WANTED[kind]}")
    if values["id"] < 1:
        raise BackupFailed(f"{place}: id isn't right")
    return values


# Checks the whole file and changes nothing. Gives back the rows for each table
def read_file(file):
    if not isinstance(file, dict) or file.get("app") != APP or not isinstance(file.get("tables"), dict):
        raise BackupFailed("This is not a Tracko backup")
    if file.get("version") != VERSION:
        raise BackupFailed("This backup is from another version of Tracko")

    tables = {table.name: table for table in get_tables()}
    for name in file["tables"]:
        if name not in tables:
            raise BackupFailed(f"This backup has a list that Tracko doesn't know: {str(name)[:40]}")

    result = {}
    for name, table in tables.items():
        rows = file["tables"].get(name, [] if name in NEW_TABLES else None)
        if not isinstance(rows, list):
            raise BackupFailed(f"This backup is not complete: {say_table(table)} is missing")
        result[name] = [read_row(table, row, f"{say_table(table)}, number {n}") for n, row in enumerate(rows, 1)]

        # No two rows can have the same id, and for example no two subjects the same name
        for column in table.c:
            if column.primary_key or column.unique:
                values = [row[column.name] for row in result[name]]
                if len(values) != len(set(values)):
                    raise BackupFailed(f"{say_table(table)}: the same {column.name} is in it twice")
        if table in (Settings.__table__, Targets.__table__) and any(row["id"] != 1 for row in result[name]):
            raise BackupFailed(f"{say_table(table)}: there can only be one, with id 1")
    check_sports(result)
    names = {row["name"].lower() for row in result["my_foods"]}
    if len(names) != len(result["my_foods"]):
        raise BackupFailed("my foods: the same name is in it twice")
    return result


# Every session needs a sport from the list, and the list can't have "Tennis" and "tennis"
def check_sports(rows):
    names = {row["name"].lower() for row in rows["sports"]}
    if len(names) != len(rows["sports"]):
        raise BackupFailed("sports: the same name is in it twice")
    if any(row["effort"] not in EFFORT_MET for row in rows["sports"]):
        raise BackupFailed("sports: effort must be light, medium or hard")
    known = {row["name"] for row in rows["sports"]} | {FOOTBALL}
    for row in rows["football_sessions"]:
        if row["sport"] not in known:
            raise BackupFailed(f"football sessions: the sport {row['sport'][:40]} isn't in the list of sports")


# Football is always in the sports, so on its own it doesn't count
def has_data(db):
    others = select(func.count()).select_from(Sport).where(Sport.name != FOOTBALL)
    return any(
        db.scalar(others if table is Sport.__table__ else select(func.count()).select_from(table))
        for table in get_tables()
    )


# What the page shows before you import
def check_file(file, db):
    rows = read_file(file)
    return {
        "rows": sum(len(some) for some in rows.values()),
        "exported_at": str(file.get("exported_at", ""))[:40],
        "has_data": has_data(db),
    }


# ---------- Changing the database ----------

# Puts everything from the file in the database, in the place of what is there now
def import_data(file, replace, db):
    rows = read_file(file)
    if not replace and has_data(db):
        raise BackupFailed("There is data in Tracko already, and importing replaces it")
    try:
        for table in reversed(get_tables()):
            db.execute(table.delete())
        for table in get_tables():
            if rows[table.name]:
                db.execute(table.insert(), rows[table.name])
        for table in get_tables():
            move_counter(table, db)
        add_football(db)  # if the file didn't have it
        db.commit()
    except SQLAlchemyError:
        db.rollback()
        raise BackupFailed("The database could not save this file, so nothing changed")
    return sum(len(some) for some in rows.values())


# PostgreSQL counts the ids itself. After an import it must go on after the highest one,
# or your next meal would get an id that is taken. The counter never goes back
def move_counter(table, db):
    if db.get_bind().dialect.name != "postgresql":
        return
    highest = db.scalar(select(func.max(table.c.id)))
    if highest:
        db.execute(
            text("SELECT setval(CAST(:counter AS regclass), greatest(nextval(CAST(:counter AS regclass)), :highest))"),
            {"counter": f"{table.name}_id_seq", "highest": highest},
        )


# Deletes all rows of one part, or of everything. The word is checked here too, and not only on the page
def reset_data(word, part, db):
    if word != WORD:
        raise BackupFailed(f"Type {WORD} in capital letters. Nothing was deleted")
    if part == "everything":
        tables = get_tables()
    elif part in PARTS:
        tables = [model.__table__ for model in PARTS[part]]
    else:
        raise BackupFailed("Tracko doesn't know that part. Nothing was deleted")
    try:
        stays = db.query(Sport).filter(Sport.name == FOOTBALL).count() if Sport.__table__ in tables else 0
        deleted = sum(db.execute(table.delete()).rowcount for table in reversed(tables))
        add_football(db)  # the first sport always stays
        db.commit()
    except SQLAlchemyError:
        db.rollback()
        raise BackupFailed("The database could not do that, so nothing was deleted")
    return deleted - stays
