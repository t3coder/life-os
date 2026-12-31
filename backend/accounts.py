# Accounts: sign up, log in, log out, and making sure that everyone only sees their own things.
#
# How "only your own things" works: every table with personal data has a user_id. A route never has to think
# of it, because it gets a UserSession. That adds "only the rows of this user" to everything it reads,
# and writes the user_id on everything it saves. PostgreSQL checks the same thing once more (row_security.py).
#
# How logging in works: the browser gets a long random word (the key) in a cookie, and sends it with every request.
# The page itself can't read that cookie, so bad code on a page can't steal it. The database only has the hash
# of the key, so somebody who reads the database can't log in with it

import hashlib
import secrets
import time
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import NamedTuple

from sqlalchemy import event, func, text
from sqlalchemy.orm import Session, with_loader_criteria

from config import IS_ONLINE
from models import BackupCode, KnownDevice, Login, OneTimeKey, Owned, Passkey, SecurityEvent, User
from passwords import NOBODY, find_problem, hash_password, is_right_password
from security_log import get_now, note
from sports import add_football
from two_step import hash_code, is_right_app_code, use_backup_code

LOGIN_DAYS = 60  # after this you log in again, always
IDLE_DAYS = 14  # and also if you didn't use it for so long
RENEW_HOURS = 24  # the key in the browser changes this often, so an old copy of it is worth nothing
CONFIRM_MINUTES = 10  # "it is really me" counts for this long
CODE_MINUTES = 10  # how long you have for the second step
MOST_LOGINS = 20  # for one account
WRONG_PINS = 5  # then you have to log in again
DEMO_HOURS = 24  # after this a demo account is deleted, with everything in it
MOST_DEMOS = 200  # at the same time

# How often one account can ask pAI on one day. The key of Groq is shared by everybody,
# and its free plan has about 300 answers a day. So online everyone gets a fair part of them
AI_LIMIT = 30 if IS_ONLINE else 300
DEMO_AI_LIMIT = 15
ALL_DEMOS_AI_LIMIT = 45  # all the demos together
ALL_AI_LIMIT = 3000  # everybody together


# Something is wrong, with a message that the page can show. status is the number that the backend answers.
# code is one word for the page, if it has to do something: "code", "locked" or "confirm"
class AccountProblem(Exception):
    def __init__(self, message, status=400, code=None):
        super().__init__(message)
        self.status = status
        self.code = code


# Who is asking: the internet address, the start of it, the browser, and the word this browser remembers
class Visit(NamedTuple):
    address: str
    place: str
    device: str
    word: str


# ---------- Only your own rows ----------

class UserSession(Session):
    def __init__(self, engine, user_id):
        if type(user_id) is not int:
            raise ValueError("A UserSession needs a user")  # never read everything by accident
        super().__init__(engine)
        self.user_id = user_id

    # Two clicks at the same moment are two requests at the same moment. A route that first looks and then saves
    # calls this, so the second one waits, and sees what the first one did. It ends with the next commit
    def wait_for_turn(self):
        if self.get_bind().dialect.name == "postgresql":  # the tests with SQLite only do one thing at a time
            self.execute(text("SELECT pg_advisory_xact_lock(4, :user_id)"), {"user_id": self.user_id})


# Runs before every read. Also for a count, a join or db.get(). So the id of somebody else gives nothing
@event.listens_for(UserSession, "do_orm_execute")
def read_only_mine(state):
    user_id = state.session.user_id
    state.statement = state.statement.options(
        with_loader_criteria(Owned, lambda table: table.user_id == user_id, include_aliases=True)
    )


# Runs before every save
@event.listens_for(UserSession, "before_flush")
def write_my_name(session, _context, _instances):
    for row in session.new:
        if isinstance(row, Owned):
            row.user_id = session.user_id


def get_owned_tables():
    return [model.__table__ for model in Owned.__subclasses__()]


# ---------- Too many tries ----------

# Remembers the last tries in memory. After too many in a while you have to wait
class Limit:
    def __init__(self, most, seconds):
        self.most = most
        self.seconds = seconds
        self.tries = defaultdict(list)

    def check(self, key):
        now = time.monotonic()
        self.tries[key] = [moment for moment in self.tries[key] if now - moment < self.seconds]
        if not self.tries[key]:
            del self.tries[key]
        elif len(self.tries[key]) >= self.most:
            raise AccountProblem("Too many tries. Wait a few minutes and try again", 429)

    def add(self, key):
        now = time.monotonic()
        if len(self.tries) > 5000:  # forget the old ones, so the list can't grow for ever
            self.tries = defaultdict(list, {
                key: moments for key, moments in self.tries.items() if moments and now - moments[-1] < self.seconds
            })
        self.tries[key].append(now)

    # Counts a try before it is checked, so a hundred guesses at the same moment don't all get through
    def start(self, key):
        self.check(key)
        self.add(key)

    # It was a right one, so it doesn't count
    def take_back(self, key):
        if self.tries.get(key):
            self.tries[key].pop()

    def is_full(self, key):
        return len(self.tries.get(key, [])) >= self.most


wrong_passwords = Limit(10, 15 * 60)  # for one email address
wrong_places = Limit(50, 15 * 60)  # for one internet address
wrong_codes = Limit(10, 15 * 60)  # for one account
new_accounts = Limit(10, 60 * 60)  # for one internet address
all_new_accounts = Limit(100, 60 * 60)  # everybody together, also the demos
mails = Limit(5, 60 * 60)  # for one email address, so nobody can fill your inbox
mail_places = Limit(20, 60 * 60)  # for one internet address
questions = Limit(60, 15 * 60)  # for one internet address: starting a fingerprint login
ALL_LIMITS = [wrong_passwords, wrong_places, wrong_codes, new_accounts, all_new_accounts, mails, mail_places, questions]


# ---------- Things that work once ----------

def hash_key(key):
    return hashlib.sha256(key.encode()).hexdigest()


# SQLite, which the tests use, forgets the time zone
def read_time(moment):
    return moment if moment.tzinfo else moment.replace(tzinfo=timezone.utc)


def make_one_time(kind, user_id, minutes, db, about=None, key=None):
    key = key or secrets.token_urlsafe(32)
    now = get_now()
    db.query(OneTimeKey).filter(OneTimeKey.ends_at < now).delete()
    db.add(OneTimeKey(key_hash=hash_key(key), kind=kind, user_id=user_id, about=about, ends_at=now + timedelta(minutes=minutes)))
    db.commit()
    return key


# Gives back (user_id, about), or None. Deleting it says if it was still there, so it can't be used twice
def use_one_time(kind, key, db):
    row = db.get(OneTimeKey, hash_key(key))
    if row is None or row.kind != kind:
        return None
    found, is_late = (row.user_id, row.about), read_time(row.ends_at) < get_now()
    was_there = db.query(OneTimeKey).filter(OneTimeKey.key_hash == hash_key(key)).delete() == 1
    db.commit()
    return found if was_there and not is_late else None


# ---------- The logins ----------

# What the route puts in the cookies: the key of this login, and the word to know this browser again
class Entry(NamedTuple):
    user: User
    key: str
    word: str
    is_new_device: bool = False


def start_login(user, visit, db, needs_code=False):
    now = get_now()
    db.query(Login).filter(Login.ends_at < now).delete()
    old = db.query(Login.id).filter(Login.user_id == user.id).order_by(Login.used_at.desc()).offset(MOST_LOGINS - 1)
    db.query(Login).filter(Login.id.in_([id for (id,) in old])).delete()
    key = secrets.token_urlsafe(32)
    ends = timedelta(hours=DEMO_HOURS) if user.is_demo else timedelta(days=LOGIN_DAYS)
    login = Login(
        user_id=user.id, key_hash=hash_key(key), renewed_at=now, made_at=now, used_at=now, device=visit.device, place=visit.place,
        needs_code=needs_code, ends_at=now + (timedelta(minutes=CODE_MINUTES) if needs_code else ends),
    )
    db.add(login)
    db.flush()
    if needs_code:
        db.commit()
        return Entry(user, key, visit.word)
    return finish_login(login, user, visit, db, key)


# You are in. If this browser is new for the account, that is written down, and the person gets a warning
def finish_login(login, user, visit, db, key):
    now = get_now()
    login.needs_code = False
    login.confirmed_at = now
    login.ends_at = now + (timedelta(hours=DEMO_HOURS) if user.is_demo else timedelta(days=LOGIN_DAYS))
    word = visit.word or secrets.token_urlsafe(24)
    is_new = not is_known(user.id, word, db)
    if is_new:
        is_first = db.query(KnownDevice).filter(KnownDevice.user_id == user.id).first() is None
        db.add(KnownDevice(user_id=user.id, word_hash=hash_key(word)))
        is_new = not is_first
    if not user.is_demo:
        note("new-device" if is_new else "log-in", user.id, visit._replace(word=word), db)
    db.commit()
    return Entry(user, key, word, is_new)


def is_known(user_id, word, db):
    if not word:
        return False
    known = db.query(KnownDevice).filter(KnownDevice.user_id == user_id, KnownDevice.word_hash == hash_key(word))
    return known.first() is not None


# A new key for a login. The one the browser has now stops working straight away
def change_key(login):
    key = secrets.token_urlsafe(32)
    login.key_hash, login.old_hash, login.old_ends_at, login.renewed_at = hash_key(key), None, None, get_now()
    return key


# The same, but once a day, and quietly. If the answer with the new key gets lost, the browser only has the old one.
# So the old one works until the new one was used, and one more minute for requests that were already on their way
def renew_key(login, db):
    now = get_now()
    is_lost = login.old_hash and login.old_ends_at is None and read_time(login.renewed_at) < now - timedelta(seconds=10)
    if read_time(login.renewed_at) > now - timedelta(hours=RENEW_HOURS) and not is_lost:
        return None
    key = secrets.token_urlsafe(32)
    login.old_hash = login.old_hash if is_lost else login.key_hash
    login.key_hash, login.old_ends_at, login.renewed_at = hash_key(key), None, now
    db.commit()
    return key


# Gives back the login that belongs to this key, or None
def find_login(key, visit, db):
    if not key:
        return None
    now, hashed = get_now(), hash_key(key)
    login = db.query(Login).filter(Login.key_hash == hashed).first()
    if login is None:
        login = db.query(Login).filter(Login.old_hash == hashed).first()
        if login is None:
            return None
        if login.old_ends_at and read_time(login.old_ends_at) < now:
            # The browser has a newer key for a while already. So somebody else kept this one
            note("old-key", login.user_id, visit, db)
            db.delete(login)
            db.commit()
            return None
    elif login.old_hash and login.old_ends_at is None:
        login.old_ends_at = now + timedelta(minutes=1)
    used = read_time(login.used_at)
    if read_time(login.ends_at) < now or used < now - timedelta(days=IDLE_DAYS):
        db.delete(login)
        db.commit()
        return None
    if now - used > timedelta(seconds=30):
        user = db.get(User, login.user_id)
        if user.pin_hash and user.lock_minutes and now - used > timedelta(minutes=user.lock_minutes):
            login.is_locked = True  # nobody was here for a while
        login.used_at = now
    if db.dirty:
        db.commit()
    return login


def find_user(email, db):
    return db.query(User).filter(User.email == email.strip().lower()).first()


# ---------- Sign up, log in, log out ----------

def sign_up(email, password, visit, db):
    new_accounts.check(visit.address)
    check_new_password(password, email)
    new_accounts.add(visit.address)
    all_new_accounts.start("all")
    # One at a time, so the old rows can never go to two people
    if db.get_bind().dialect.name == "postgresql":
        db.execute(text("SELECT pg_advisory_xact_lock(2)"))
    if find_user(email, db):
        raise AccountProblem("There is already an account with this email. Log in instead", 409)
    is_first = db.query(User).filter(User.is_demo.is_(False)).first() is None
    user = make_user(db, email=email.strip().lower(), password_hash=hash_password(password))
    if is_first:
        take_old_rows(user, db)
    note("signed-up", user.id, visit, db)
    start_account(user, db)
    return start_login(user, visit, db)


def make_user(db, **values):
    user = User(created_at=get_now(), **values)
    db.add(user)
    db.flush()  # get the id
    return user


# From before there were accounts, no row has a user. The first person who signs up gets all of those
def take_old_rows(user, db):
    for table in get_owned_tables():
        db.execute(table.update().where(table.c.user_id.is_(None)).values(user_id=user.id))


# Everybody starts with football in their sports
def start_account(user, db):
    db.commit()
    with UserSession(db.get_bind(), user.id) as mine:
        add_football(mine)
        mine.commit()


def check_new_password(password, email):
    problem = find_problem(password, email.strip())
    if problem:
        raise AccountProblem(problem, 422)


# With the two-step login on, this is only the first step
def log_in(email, password, visit, db):
    user = find_user(email, db)
    check_password(user, email, password, visit, db, AccountProblem("The email or the password is wrong", 401))
    return start_login(user, visit, db, needs_code=bool(user.two_step))


# Raises "wrong" if it isn't right. Too many wrong ones and you have to wait.
# A browser you used before counts for itself. So somebody who keeps guessing can't keep you out of your own account
def check_password(user, email, password, visit, db, wrong):
    key = email.strip().lower()
    if user and is_known(user.id, visit.word, db):
        key += " " + hash_key(visit.word)
    wrong_passwords.check(key)
    wrong_places.start(visit.address)
    wrong_passwords.add(key)
    # Without a user it still checks a password. Otherwise the quick answer tells you which emails are here
    is_right = is_right_password(password, user.password_hash if user and not user.is_demo else NOBODY)
    if user and is_right:
        wrong_passwords.take_back(key)
        wrong_places.take_back(visit.address)
        return
    note("many-wrong" if wrong_passwords.is_full(key) else "wrong-password", user.id if user else None, visit, db)
    db.commit()
    raise wrong


def log_out(key, db):
    db.query(Login).filter((Login.key_hash == hash_key(key)) | (Login.old_hash == hash_key(key))).delete()
    db.commit()


# ---------- The second step ----------

# Is this a right code? For an account with an app: a code of the app. With email: the code from the email.
# A backup code works for both. status is 401 if you are not in yet. If you are, it must be another one,
# because the page takes 401 as "you are logged out"
def check_code(user, code, visit, db, status):
    wrong_codes.start(user.id)
    digits = "".join(code.split())
    if user.two_step == "app" and digits.isdigit() and len(digits) == 6:
        is_right = is_right_app_code(user, digits, db)
    elif user.two_step == "email" and digits.isdigit() and len(digits) == 6:
        is_right = use_one_time("code", hash_code(f"{user.id} {digits}"), db) is not None
    else:
        is_right = use_backup_code(user, code, db)
        if is_right:
            note("backup-code", user.id, visit, db)
    if not is_right:
        note("wrong-code", user.id, visit, db)
        db.commit()
        raise AccountProblem("That code isn't right, or it was used already", status)
    wrong_codes.take_back(user.id)
    db.commit()


# For the two-step login by email
def make_mail_code(user, db):
    mails.start(f"code {user.id}")
    code = f"{secrets.randbelow(1_000_000):06}"
    db.query(OneTimeKey).filter(OneTimeKey.user_id == user.id, OneTimeKey.kind == "code").delete()
    make_one_time("code", user.id, CODE_MINUTES, db, key=hash_code(f"{user.id} {code}"))
    return code


def do_second_step(login, code, visit, db):
    if not login.needs_code:
        raise AccountProblem("You are logged in already")
    user = db.get(User, login.user_id)
    check_code(user, code, visit, db, 401)
    return finish_login(login, user, visit, db, change_key(login))


# ---------- "It is really me", before something important changes ----------

def confirm(login, password, code, visit, db):
    user = db.get(User, login.user_id)
    if user.is_demo:
        raise AccountProblem("A demo has no password. Make an account for this")
    check_password(user, user.email, password, visit, db, AccountProblem("That is not your password"))
    if user.two_step:
        check_code(user, code, visit, db, 400)
    login.confirmed_at = get_now()
    db.commit()


def need_confirmed(login):
    if login.confirmed_at is None or read_time(login.confirmed_at) < get_now() - timedelta(minutes=CONFIRM_MINUTES):
        raise AccountProblem("Show that it is you first", 403, "confirm")


# ---------- Changing the account ----------

def log_out_others(login, db):
    others = db.query(Login).filter(Login.user_id == login.user_id, Login.id != login.id)
    count = others.delete()
    db.query(OneTimeKey).filter(OneTimeKey.user_id == login.user_id).delete()
    return count


# Also logs you out everywhere else, for if somebody knows your old password. Gives back the new key
def change_password(login, new, visit, db):
    need_confirmed(login)
    user = db.get(User, login.user_id)
    check_new_password(new, user.email)
    user.password_hash = hash_password(new)
    log_out_others(login, db)
    note("password", user.id, visit, db)
    key = change_key(login)
    db.commit()
    return key


# With the link from the email. The two-step login still comes after this
def reset_password(key, new, visit, db):
    found = db.get(OneTimeKey, hash_key(key))
    user = db.get(User, found.user_id) if found and found.kind == "password" else None
    if user:
        check_new_password(new, user.email)  # a password that is too easy doesn't use up the link
    if user is None or use_one_time("password", key, db) is None:
        raise AccountProblem("This link is too old, or it was used already. Ask for a new one")
    set_password(user, new, "password-reset", visit, db)
    user.email_ok = True  # you could read the email
    db.commit()
    return user


def set_password(user, new, kind, visit, db):
    user.password_hash = hash_password(new)
    db.query(Login).filter(Login.user_id == user.id).delete()
    db.query(OneTimeKey).filter(OneTimeKey.user_id == user.id).delete()
    note(kind, user.id, visit, db)


# ---------- The app lock ----------

def check_pin(pin):
    if not (pin.isdigit() and 4 <= len(pin) <= 8):
        raise AccountProblem("The PIN must be 4 to 8 numbers", 422)
    if len(set(pin)) == 1 or pin in "0123456789" or pin in "9876543210":
        raise AccountProblem("That PIN is too easy to guess", 422)


# A PIN is short, so it is mixed with SECRET_KEY. Somebody with only the database can't try all of them
def set_pin(login, pin, minutes, visit, db):
    need_confirmed(login)
    user = db.get(User, login.user_id)
    if pin is not None:
        check_pin(pin)
        user.pin_hash = hash_password(hash_code(pin))
    elif not user.pin_hash:
        raise AccountProblem("Choose a PIN first", 422)
    user.lock_minutes = minutes
    note("pin-on", user.id, visit, db)
    db.commit()


def remove_pin(login, visit, db):
    need_confirmed(login)
    db.get(User, login.user_id).pin_hash = None
    db.query(Login).filter(Login.user_id == login.user_id).update({"is_locked": False, "wrong_pins": 0})
    note("pin-off", login.user_id, visit, db)
    db.commit()


# From now on this login gets nothing, until the PIN or a fingerprint. The backend refuses it, not only the page
def lock_app(login, db):
    if db.get(User, login.user_id).pin_hash:
        login.is_locked = True
        db.commit()


def unlock_app(login, pin, visit, db):
    user = db.get(User, login.user_id)
    # Counts the try first, and only then checks it
    has_tries = db.query(Login).filter(Login.id == login.id, Login.wrong_pins < WRONG_PINS).update({"wrong_pins": Login.wrong_pins + 1})
    db.commit()
    if has_tries and user.pin_hash and is_right_password(hash_code(pin), user.pin_hash):
        open_lock(login, db)
        return
    db.refresh(login)
    if login.wrong_pins >= WRONG_PINS:
        note("wrong-pins", user.id, visit, db)
        db.delete(login)
        db.commit()
        raise AccountProblem("That was wrong 5 times. Log in again", 401)
    left = WRONG_PINS - login.wrong_pins
    raise AccountProblem(f"That is not the PIN. {left} {'try' if left == 1 else 'tries'} left")


def open_lock(login, db):
    login.is_locked, login.wrong_pins, login.used_at = False, 0, get_now()
    db.commit()


# ---------- Deleting ----------

# Deletes the accounts with these ids, and everything they saved
def delete_users(ids, db):
    for table in get_owned_tables():
        db.execute(table.delete().where(table.c.user_id.in_(ids)))
    for model in (Login, KnownDevice, BackupCode, Passkey, OneTimeKey, SecurityEvent):
        db.query(model).filter(model.user_id.in_(ids)).delete()
    db.query(User).filter(User.id.in_(ids)).delete()
    db.commit()


# ---------- The demo ----------

# Every visitor gets a demo of their own, so nobody sees what somebody else typed.
# fill puts the made-up data in it (demo.py)
def start_demo(visit, fill, db):
    new_accounts.start(visit.address)
    all_new_accounts.start("all")
    too_old = get_now() - timedelta(hours=DEMO_HOURS)
    old = [id for (id,) in db.query(User.id).filter(User.is_demo.is_(True), User.created_at < too_old)]
    if old:
        delete_users(old, db)
    if db.query(User).filter(User.is_demo.is_(True)).count() >= MOST_DEMOS:
        raise AccountProblem("Too many people are trying the demo right now. Try again later", 503)
    user = make_user(db, email=f"demo-{secrets.token_hex(8)}", password_hash="", is_demo=True)
    start_account(user, db)
    with UserSession(db.get_bind(), user.id) as mine:
        fill(mine)
        mine.commit()
    return start_login(user, visit, db)


# ---------- How often you can ask pAI ----------

asks = Limit(15, 60)  # for one account in a minute


def count_ai(user_id, db):
    try:
        asks.start(user_id)
    except AccountProblem:
        raise AccountProblem("That was a lot of questions at once. Wait a minute", 429)
    today = datetime.now().date()
    user = db.get(User, user_id)
    if user.ai_day != today:
        user.ai_day, user.ai_count = today, 0
        db.flush()
    if user.ai_count >= (DEMO_AI_LIMIT if user.is_demo else AI_LIMIT):
        raise AccountProblem("That was a lot of questions for one day. pAI is back tomorrow", 429)
    counted = db.query(func.sum(User.ai_count)).filter(User.ai_day == today)
    if user.is_demo and (counted.filter(User.is_demo.is_(True)).scalar() or 0) >= ALL_DEMOS_AI_LIMIT:
        raise AccountProblem("pAI had a lot of visitors today. Everything else in the demo still works", 429)
    if (counted.scalar() or 0) >= ALL_AI_LIMIT:
        raise AccountProblem("pAI had a lot of questions today. Everything else still works", 429)
    user.ai_count = User.ai_count + 1  # the database adds it, so two requests at once both count
    db.commit()
