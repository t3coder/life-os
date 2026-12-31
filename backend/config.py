# What is different between your own computer and the internet, and the secrets that Tracko needs itself.
# Everything comes from the settings of the computer it runs on, or from backend/.env

import os
import secrets
from pathlib import Path

from dotenv import load_dotenv

HERE = Path(__file__).parent
load_dotenv(HERE / ".env")  # on your own computer


def read(name):
    return os.getenv(name, "").strip()


# The address of the page when it is online, like https://tracko.vercel.app. Empty on your own computer
SITE = read("FRONTEND_URL").rstrip("/")
IS_ONLINE = bool(SITE)
if IS_ONLINE and not SITE.startswith("https://"):
    raise RuntimeError("FRONTEND_URL must start with https://")

# The pages that may talk to the backend. 5173 is "npm run dev" and 4173 is "npm run preview"
ORIGINS = [SITE] if IS_ONLINE else ["http://localhost:5173", "http://localhost:4173"]

# Only the website knows this word and adds it to every request. So nobody can go around the website
# and talk to the backend directly. Your own computer doesn't need it
ORIGIN_SECRET = read("ORIGIN_SECRET")
if IS_ONLINE and len(ORIGIN_SECRET) < 20:
    raise RuntimeError("ORIGIN_SECRET is missing or too short. Use the same long random word here and at Vercel")


# The key that locks a few things in the database, like the secret of the two-step login.
# Somebody who only has the database can't read those. On your own computer it is made once, in a file
# that git ignores
def read_secret_key():
    key = read("SECRET_KEY")
    if not key and IS_ONLINE:
        raise RuntimeError("SECRET_KEY is missing. Make a long random one, and never change it")
    if not key:
        file = HERE / "secret.key"
        if not file.exists():
            file.write_text(secrets.token_urlsafe(48), encoding="utf-8")
        key = file.read_text(encoding="utf-8").strip()
    if len(key) < 32:
        raise RuntimeError("SECRET_KEY is too short. It needs at least 32 letters")
    return key


SECRET_KEY = read_secret_key()
