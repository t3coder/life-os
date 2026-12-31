# Export, import and reset of all your data. The Settings page uses it.
#
# Everything here is one transaction: either all of it is saved, or nothing changes at all.
# The tables themselves always stay. Only the rows in them come and go

import json
import math
from datetime import date, datetime, time, timezone
from pathlib import Path

from sqlalchemy import func, inspect, select, text
from sqlalchemy.exc import SQLAlchemyError

from accounts import get_owned_tables
from models import (
    Assignment,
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

# What "Reset only one part" can delete. "everything" is all of your own things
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
OLD_NEWS = "news_articles"  # older backups have it. It is left out now
ONE_ROW = [Settings.__tablename__, Targets.__tablename__]  # everybody has one row, and in the file its id is 1


# The first name of Tracko. It stays in the files, so the backups you made before still work
APP = "LifeOS"


# Something is wrong with the file, the word or the database, with a message that the page can show
class BackupFailed(Exception):
    pass


# Every table with personal things. Not the news, because that is the same for everybody
get_tables = get_owned_tables


# user_id is not in the file. So you can also import your backup in another account
def get_columns(table):
    return [column for column in table.c if column.name != "user_id"]


# These core statements don't go through UserSession the way queries do, so they say it themselves
def is_mine(table, db):
    return table.c.user_id == db.user_id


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
    tables = {}
    for table in get_tables():
        rows = db.execute(select(*get_columns(table)).where(is_mine(table, db)).order_by(table.c.id)).mappings()
        tables[table.name] = [{name: write_value(value) for name, value in row.items()} for row in rows]
    for one in ONE_ROW:
        for row in tables[one]:
            row["id"] = 1
    return {
        "app": APP,
        "version": VERSION,
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "tables": tables,
    }


# Runs once, just before the tables get users (add_users in database.py). It writes everything to a file
# in backend/backups, the same kind of file as "Export everything". If that fails, the backend doesn't start,
# and then nothing in the database has changed
def save_before_accounts(engine, folder=Path(__file__).parent / "backups"):
    look = inspect(engine)
    names = [table.name for table in get_tables() if look.has_table(table.name)]
    if not names or any(column["name"] == "user_id" for column in look.get_columns(names[0])):
        return None  # an empty database, or it has users already
    tables = {table.name: [] for table in get_tables()}
    with engine.connect() as connection:
        for name in names:
            rows = connection.execute(text(f"SELECT * FROM {name} ORDER BY id")).mappings()
            tables[name] = [{key: write_value(value) for key, value in row.items()} for row in rows]
    now = datetime.now(timezone.utc)
    content = {"app": APP, "version": VERSION, "exported_at": now.isoformat(), "tables": tables}
    folder.mkdir(exist_ok=True)
    file = folder / f"before-accounts-{now:%Y-%m-%d-%H%M%S}.json"
    file.write_text(json.dumps(content, ensure_ascii=False, indent=1), encoding="utf-8")
    json.loads(file.read_text(encoding="utf-8"))  # it can really be read again
    return file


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
    names = [column.name for column in get_columns(table)]
    for name in row:
        if name not in names:
            raise BackupFailed(f"{place} has something that Tracko doesn't know: {str(name)[:40]}")

    values = {}
    for column in get_columns(table):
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
        if name not in tables and name != OLD_NEWS:
            raise BackupFailed(f"This backup has a list that Tracko doesn't know: {str(name)[:40]}")

    result = {}
    for name, table in tables.items():
        rows = file["tables"].get(name, [] if name in NEW_TABLES else None)
        if not isinstance(rows, list):
            raise BackupFailed(f"This backup is not complete: {say_table(table)} is missing")
        result[name] = [read_row(table, row, f"{say_table(table)}, number {n}") for n, row in enumerate(rows, 1)]

        # No two rows can have the same id, and for example no two subjects the same name
        for column in ("id", "name") if name == Subject.__tablename__ else ("id",):
            values = [row[column] for row in result[name]]
            if len(values) != len(set(values)):
                raise BackupFailed(f"{say_table(table)}: the same {column} is in it twice")
        if name in ONE_ROW and any(row["id"] != 1 for row in result[name]):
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
    def count(table):
        rows = select(func.count()).select_from(table).where(is_mine(table, db))
        return db.scalar(rows.where(table.c.name != FOOTBALL) if table is Sport.__table__ else rows)

    return any(count(table) for table in get_tables())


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
    db.wait_for_turn()
    if not replace and has_data(db):
        raise BackupFailed("There is data in Tracko already, and importing replaces it")
    try:
        for table in get_tables():
            db.execute(table.delete().where(is_mine(table, db)))
            # Every row gets a new id, because somebody else can have the old one. They stay in the same order
            mine = [{**row, "user_id": db.user_id} for row in sorted(rows[table.name], key=lambda row: row["id"])]
            for row in mine:
                del row["id"]
            if mine:
                db.execute(table.insert(), mine)
        add_football(db)  # if the file didn't have it
        db.commit()
    except SQLAlchemyError:
        db.rollback()
        raise BackupFailed("The database could not save this file, so nothing changed")
    return sum(len(some) for some in rows.values())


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
    db.wait_for_turn()
    try:
        stays = db.query(Sport).filter(Sport.name == FOOTBALL).count() if Sport.__table__ in tables else 0
        deleted = sum(db.execute(table.delete().where(is_mine(table, db))).rowcount for table in tables)
        add_football(db)  # the first sport always stays
        db.commit()
    except SQLAlchemyError:
        db.rollback()
        raise BackupFailed("The database could not do that, so nothing was deleted")
    return deleted - stays
