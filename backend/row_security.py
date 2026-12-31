# The second wall. accounts.py makes sure that you only see your own rows, and here PostgreSQL checks it once more
# (Row Level Security). So if there is ever a mistake in our own code, the database still refuses.
#
# How it works: a request with your things runs as "tracko_app", a role that can do very little. It can't see the
# accounts or the logins at all. Of the other tables it only gets the rows with the user_id of this request

from psycopg.errors import InsufficientPrivilege
from sqlalchemy import event, text
from sqlalchemy.exc import DBAPIError

from accounts import UserSession
from config import IS_ONLINE

ROLE = "tracko_app"
MINE = "user_id = nullif(current_setting('tracko.user_id', true), '')::integer"  # without a user it is nothing

walls = set()  # the databases that have it


# shared: tables that everybody may read and add to, like the news
def add_row_security(engine, tables, shared=()):
    if engine.dialect.name != "postgresql":
        return  # the tests with SQLite
    try:
        with engine.begin() as connection:
            run = lambda words: connection.execute(text(words))
            run("SELECT pg_advisory_xact_lock(3)")
            if not run(f"SELECT 1 FROM pg_roles WHERE rolname = '{ROLE}'").first():
                run(f"CREATE ROLE {ROLE} NOLOGIN")
            run(f"GRANT {ROLE} TO CURRENT_USER")
            run(f"GRANT USAGE ON SCHEMA public TO {ROLE}")
            run(f"REVOKE ALL ON ALL TABLES IN SCHEMA public FROM {ROLE}")  # start with nothing
            for table in tables:
                name = table.name
                run(f"GRANT SELECT, INSERT, UPDATE, DELETE ON {name} TO {ROLE}")
                run(f"GRANT USAGE ON SEQUENCE {name}_id_seq TO {ROLE}")
                run(f"ALTER TABLE {name} ENABLE ROW LEVEL SECURITY")
                run(f"DROP POLICY IF EXISTS only_mine ON {name}")
                run(f"CREATE POLICY only_mine ON {name} TO {ROLE} USING ({MINE}) WITH CHECK ({MINE})")
            for table in shared:
                run(f"GRANT SELECT, INSERT ON {table.name} TO {ROLE}")
                run(f"GRANT USAGE ON SEQUENCE {table.name}_id_seq TO {ROLE}")
    except DBAPIError as error:
        if IS_ONLINE or not isinstance(error.orig, InsufficientPrivilege):
            raise
        print("The database user may not make a new role, so Row Level Security is off. Your data is still separate, see accounts.py")
        return
    walls.add(engine.url)


# Runs at the start of every transaction of a UserSession. "true" means: only until the end of this transaction
@event.listens_for(UserSession, "after_begin")
def become_small(session, _transaction, connection):
    if connection.engine.url in walls:
        connection.execute(
            text("SELECT set_config('role', :role, true), set_config('tracko.user_id', :user_id, true)"),
            {"role": ROLE, "user_id": str(session.user_id)},
        )
