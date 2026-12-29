import os
from pathlib import Path

from dotenv import load_dotenv
from sqlalchemy import create_engine, text

# Load the .env file that sits next to this file
load_dotenv(Path(__file__).parent / ".env")

DATABASE_URL = os.getenv("DATABASE_URL")

if not DATABASE_URL:
    raise RuntimeError("DATABASE_URL is missing. Add it to backend/.env")

engine = create_engine(DATABASE_URL)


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
