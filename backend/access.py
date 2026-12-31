# Who is asking, and may they? Every route gets its database session from here.
#
#   get_open_db   sees everything. Only for the accounts
#   get_user_id   the id of the person, or the answer is 401 (log in), 423 (the app is locked) or 429 (too fast)
#   get_db        a session that only has the things of that person

from fastapi import Depends, Request
from sqlalchemy.orm import Session

import database
from accounts import AccountProblem, Limit, UserSession, Visit, count_ai, find_login
from config import IS_ONLINE
from guard import find_address
from security_log import note

# "__Host-" is a promise that the browser checks: only over https, and only for exactly this website
START = "__Host-" if IS_ONLINE else ""
KEY_COOKIE = START + "tracko"
WORD_COOKIE = START + "tracko-device"
YEAR = 365 * 24 * 60 * 60

MOST_FOR_ONE = Limit(600, 60)  # requests of one account in a minute
MOST_CHANGES = Limit(3000, 24 * 60 * 60)  # and changes in a day, so nobody can fill the database


# httponly: the code on the page can't read it. strict: other websites can't make your browser send it
def set_cookie(response, name, value, seconds):
    response.set_cookie(name, value, max_age=seconds, path="/", httponly=True, secure=IS_ONLINE, samesite="strict")


def set_cookies(response, entry, days):
    set_cookie(response, KEY_COOKIE, entry.key, days * 24 * 60 * 60)
    if entry.word:
        set_cookie(response, WORD_COOKIE, entry.word, YEAR)


def forget_key(response):
    response.delete_cookie(KEY_COOKIE, path="/", httponly=True, secure=IS_ONLINE, samesite="strict")


# "Mozilla/5.0 (Windows NT 10.0...) Chrome/140 ..." to "Chrome on Windows"
def say_device(agent):
    browsers = (("Edg", "Edge"), ("OPR/", "Opera"), ("SamsungBrowser", "Samsung Internet"), ("Firefox", "Firefox"),
                ("FxiOS", "Firefox"), ("CriOS", "Chrome"), ("Chrome", "Chrome"), ("Safari", "Safari"))
    systems = (("Windows", "Windows"), ("Android", "Android"), ("iPhone", "iPhone"), ("iPad", "iPad"),
               ("Mac OS", "Mac"), ("CrOS", "a Chromebook"), ("Linux", "Linux"))
    browser = next((name for sign, name in browsers if sign in agent), "A browser")
    system = next((name for sign, name in systems if sign in agent), None)
    return f"{browser} on {system}" if system else browser


# Only the start of the address. That says enough to know if it was you, and not exactly where you are
def say_place(address):
    if address in ("127.0.0.1", "::1", "testclient"):
        return "this computer"
    if ":" in address:
        return ":".join(address.split(":")[:3]) + ":x"
    return ".".join(address.split(".")[:3]) + ".x" if address.count(".") == 3 else "unknown"


def get_visit(request: Request):
    headers = {name.lower(): value for name, value in request.headers.items()}
    address = find_address(request.scope, headers)
    word = request.cookies.get(WORD_COOKIE, "")[:100]
    return Visit(address, say_place(address), say_device(headers.get("user-agent", "")), word)


def get_open_db():
    with Session(database.engine) as db:
        yield db


# Also a login that still needs its code, or that is locked. Only the routes for exactly that use this one
def get_any_login(request: Request, visit: Visit = Depends(get_visit), db: Session = Depends(get_open_db)):
    login = find_login(request.cookies.get(KEY_COOKIE), visit, db)
    if login is None:
        raise AccountProblem("Log in first", 401)
    return login


def get_login(login=Depends(get_any_login)):
    if login.needs_code:
        raise AccountProblem("Type the code first", 401, "code")
    if login.is_locked:
        raise AccountProblem("Tracko is locked", 423, "locked")
    return login


def get_user_id(
    request: Request, login=Depends(get_login), visit: Visit = Depends(get_visit), db: Session = Depends(get_open_db)
):
    user_id = login.user_id
    try:
        MOST_FOR_ONE.start(user_id)
        if request.method != "GET":
            MOST_CHANGES.start(user_id)
    except AccountProblem:
        note("too-fast", user_id, visit, db)
        db.commit()
        raise AccountProblem("That is a lot at once. Wait a minute", 429)
    db.rollback()  # gives the connection back. The route needs one too, and there are only 15 for everybody
    return user_id


# The session of every other route. It only sees the rows of this user (accounts.py and row_security.py)
def get_db(user_id: int = Depends(get_user_id)):
    with UserSession(database.engine, user_id) as db:
        yield db


# For the routes that ask the AI. It counts them, and stops you after a lot in one day
def use_ai(user_id: int = Depends(get_user_id), db: Session = Depends(get_open_db)):
    count_ai(user_id, db)
