import os
from pathlib import Path

from dotenv import load_dotenv
from sqlalchemy import create_engine

# Load the .env file that sits next to this file
load_dotenv(Path(__file__).parent / ".env")

DATABASE_URL = os.getenv("DATABASE_URL")

if not DATABASE_URL:
    raise RuntimeError("DATABASE_URL is missing. Add it to backend/.env")

engine = create_engine(DATABASE_URL)
