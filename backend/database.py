import os
from contextlib import contextmanager

from sqlalchemy import create_engine, text

from config import IS_ONLINE  # this also loads the .env file

DATABASE_URL = os.getenv("DATABASE_URL")

if not DATABASE_URL:
    raise RuntimeError("DATABASE_URL is missing. Add it to backend/.env")

# Online the address often starts with "postgres://". SQLAlchemy also wants to know the driver, which is psycopg
for start in ("postgres://", "postgresql://"):
    if DATABASE_URL.startswith(start):
        DATABASE_URL = "postgresql+psycopg://" + DATABASE_URL.removeprefix(start)

# Between the backend and the database everything must be locked too (TLS)
if IS_ONLINE and "sslmode=" not in DATABASE_URL:
    DATABASE_URL += ("&" if "?" in DATABASE_URL else "?") + "sslmode=require"
if IS_ONLINE and any(f"sslmode={weak}" in DATABASE_URL for weak in ("disable", "allow", "prefer")):
    raise RuntimeError("The database must use a safe connection. Put sslmode=require in DATABASE_URL")

# pool_pre_ping: a free database goes to sleep. This checks that a connection still works before it is used.
# hide_parameters: an error in the backend window shows the question to the database, but not what you typed
# prepare_threshold: the "pooler" of Neon gives every transaction another connection, so nothing may be remembered between them
engine = create_engine(
    DATABASE_URL, pool_pre_ping=True, hide_parameters=True,
    connect_args={"prepare_threshold": None} if "-pooler" in DATABASE_URL else {},
)


# Two backends can start at the same moment, for example in an old window and in a new one.
# Then the second one waits here until the first one has the tables ready
@contextmanager
def one_at_a_time(engine):
    if engine.dialect.name != "postgresql":
        yield
        return
    with engine.begin() as connection:
        connection.execute(text("SELECT pg_advisory_xact_lock(4)"))
        yield


# Base.metadata.create_all makes new tables, but it never changes a table that is there already.
# So a new column is added here, and the old rows stay as they are
def add_new_columns(engine):
    if engine.dialect.name != "postgresql":
        return  # the tests use an empty database, where create_all makes every column
    with engine.begin() as connection:
        connection.execute(text("ALTER TABLE settings ADD COLUMN IF NOT EXISTS height_cm DOUBLE PRECISION"))
        # The sessions from before there were other sports are all football
        connection.execute(text(
            "ALTER TABLE football_sessions ADD COLUMN IF NOT EXISTS sport VARCHAR NOT NULL DEFAULT 'Football'"
        ))


# From before there were accounts. The tables get a user_id, and a name only has to be new for one person.
# It never deletes a row. The first person who signs up gets the old ones (see accounts.py)
def add_users(engine, tables):
    if engine.dialect.name != "postgresql":
        return
    with engine.begin() as connection:
        for table in tables:
            connection.execute(text(f"ALTER TABLE {table.name} ADD COLUMN IF NOT EXISTS user_id INTEGER"))
        for name in ("sports", "my_foods", "subjects"):
            connection.execute(text(f"ALTER TABLE {name} DROP CONSTRAINT IF EXISTS {name}_name_key"))
            connection.execute(text(f"DROP INDEX IF EXISTS {name}_name_small_letters"))
        # These two had one row, always with id 1, and the counter of PostgreSQL didn't know.
        # Without this the next person would also get id 1, and that is taken
        for name in ("settings", "targets"):
            connection.execute(text(
                f"SELECT setval('{name}_id_seq', greatest(nextval('{name}_id_seq'), (SELECT max(id) FROM {name})))"
            ))
        for table in tables:
            for index in table.indexes:
                index.create(connection, checkfirst=True)
