from sqlalchemy import Column, Integer, String, Date, DateTime, Boolean, Float, Index, Time, func
from sqlalchemy.orm import declarative_base

Base = declarative_base()


# Every table with personal things has the user they belong to. accounts.py fills it in and checks it
class Owned:
    user_id = Column(Integer, index=True)


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True)
    email = Column(String, unique=True, nullable=False)  # always in small letters
    email_ok = Column(Boolean, nullable=False, default=False)  # you clicked the link in the email
    password_hash = Column(String, nullable=False)  # never the password itself
    is_demo = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime(timezone=True), nullable=False)
    ai_day = Column(Date)  # how often you asked pAI on this day
    ai_count = Column(Integer, nullable=False, default=0)
    two_step = Column(String, nullable=False, default="")  # "" is off, "app" or "email" (two_step.py)
    app_secret = Column(String)  # shared with your authenticator app, and locked with SECRET_KEY
    app_last = Column(Integer, nullable=False, default=0)  # the last code you used, so nobody can use it again
    pin_hash = Column(String)  # empty: no app lock
    lock_minutes = Column(Integer)  # the app locks itself after this long without you
    passkey_name = Column(String)  # random letters: what your phone or laptop calls you, and not your email


# ---------- For the accounts (accounts.py and the files next to it) ----------

# One row for each browser that is logged in
class Login(Base):
    __tablename__ = "logins"

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, nullable=False, index=True)
    key_hash = Column(String, unique=True, nullable=False)  # the browser has the key, and this is only its hash
    old_hash = Column(String, index=True)  # the key before this one
    old_ends_at = Column(DateTime(timezone=True))  # empty until the new key is used
    renewed_at = Column(DateTime(timezone=True), nullable=False)  # when the key was made
    made_at = Column(DateTime(timezone=True), nullable=False)
    used_at = Column(DateTime(timezone=True), nullable=False)
    ends_at = Column(DateTime(timezone=True), nullable=False)
    device = Column(String, nullable=False)  # for example "Chrome on Windows"
    place = Column(String, nullable=False)  # the start of the internet address
    needs_code = Column(Boolean, nullable=False, default=False)  # the password was right, and now the second step
    confirmed_at = Column(DateTime(timezone=True))  # the last time you showed that it is really you
    is_locked = Column(Boolean, nullable=False, default=False)  # the app lock
    wrong_pins = Column(Integer, nullable=False, default=0)


# The browsers you used before. A login from another one is news
class KnownDevice(Base):
    __tablename__ = "known_devices"

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, nullable=False, index=True)
    word_hash = Column(String, nullable=False, index=True)  # the browser keeps a random word, and this is its hash


# For when you don't have your phone: each code works once
class BackupCode(Base):
    __tablename__ = "backup_codes"

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, nullable=False, index=True)
    code_hash = Column(String, nullable=False)


# A fingerprint, face or security key that can log you in. The fingerprint itself never leaves your device
class Passkey(Base):
    __tablename__ = "passkeys"

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, nullable=False, index=True)
    credential_id = Column(String, unique=True, nullable=False)
    public_key = Column(String, nullable=False)  # can check a signature, and can't make one
    uses = Column(Integer, nullable=False, default=0)  # the device counts them. Going down means a copy
    name = Column(String, nullable=False)  # for example "Chrome on Windows"
    made_at = Column(DateTime(timezone=True), nullable=False)


# Links in an email, codes in an email, and the question that a fingerprint answers. Each one works once
class OneTimeKey(Base):
    __tablename__ = "one_time_keys"

    key_hash = Column(String, primary_key=True)
    kind = Column(String, nullable=False)
    user_id = Column(Integer, index=True)
    about = Column(String)  # for example the new email address
    ends_at = Column(DateTime(timezone=True), nullable=False)


# What happened with an account: logins, wrong passwords and changes. Never what you logged, or a password
class SecurityEvent(Base):
    __tablename__ = "security_events"

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, index=True)  # empty if there is no account with that email
    at = Column(DateTime(timezone=True), nullable=False, index=True)
    kind = Column(String, nullable=False)  # one of the names in KINDS (security_log.py)
    device = Column(String, nullable=False)
    place = Column(String, nullable=False)
    word_hash = Column(String)  # which browser it was, see KnownDevice
    is_seen = Column(Boolean, nullable=False, default=False)  # you saw the warning about it


class Assignment(Owned, Base):
    __tablename__ = "assignments"

    id = Column(Integer, primary_key=True)
    title = Column(String, nullable=False)
    subject = Column(String)
    due_date = Column(Date)
    done = Column(Boolean, default=False)
    estimated_minutes = Column(Integer)
    actual_minutes = Column(Integer)


class StudySession(Owned, Base):
    __tablename__ = "study_sessions"

    id = Column(Integer, primary_key=True)
    subject = Column(String, nullable=False)
    topic = Column(String)
    planned_minutes = Column(Integer)
    actual_minutes = Column(Integer)
    started_at = Column(DateTime(timezone=True), nullable=False)
    ended_at = Column(DateTime(timezone=True))  # empty while the session is running


class NewsArticle(Base):
    __tablename__ = "news_articles"

    id = Column(Integer, primary_key=True)
    title = Column(String, nullable=False)
    description = Column(String)
    url = Column(String, unique=True, nullable=False)  # unique: no two rows can share a url
    source = Column(String)
    published_at = Column(DateTime(timezone=True), nullable=False)
    fetched_at = Column(DateTime(timezone=True), nullable=False)


class Workout(Owned, Base):
    __tablename__ = "workouts"

    id = Column(Integer, primary_key=True)
    date = Column(Date, nullable=False)
    exercise = Column(String, nullable=False)
    sets = Column(Integer, nullable=False)
    reps = Column(Integer, nullable=False)
    weight_kg = Column(Float)  # Float allows decimals like 22.5. Empty means no weight used
    notes = Column(String)


class Sport(Owned, Base):
    __tablename__ = "sports"

    id = Column(Integer, primary_key=True)
    name = Column(String, nullable=False)
    effort = Column(String, nullable=False)  # "light", "medium" or "hard", for the calories
    has_goals = Column(Boolean, nullable=False, default=False)

    # "Tennis" and "tennis" are the same sport
    __table_args__ = (Index("sports_one_name", "user_id", func.lower(name), unique=True),)


# The sessions of every sport. The name is from when there was only football
class FootballSession(Owned, Base):
    __tablename__ = "football_sessions"

    id = Column(Integer, primary_key=True)
    # The name of the sport. Newer than the table, see add_new_columns in database.py
    sport = Column(String, nullable=False, default="Football", server_default="Football")
    date = Column(Date, nullable=False)
    type = Column(String, nullable=False)  # "training", "match" or "other". Always "other" if it isn't football
    minutes = Column(Integer, nullable=False)
    goals = Column(Integer, nullable=False)
    assists = Column(Integer, nullable=False)
    notes = Column(String)


class Meal(Owned, Base):
    __tablename__ = "meals"

    id = Column(Integer, primary_key=True)
    date = Column(Date, nullable=False)
    meal_type = Column(String, nullable=False)  # for example "breakfast" or "lunch"
    description = Column(String, nullable=False)
    calories = Column(Integer)
    protein_g = Column(Float)


# The calories and protein that you corrected yourself. They come before every other number
class MyFood(Owned, Base):
    __tablename__ = "my_foods"

    id = Column(Integer, primary_key=True)
    name = Column(String, nullable=False)
    grams = Column(Float)  # the numbers are for this many grams. Empty: for one serving
    calories = Column(Integer, nullable=False)
    protein_g = Column(Float)

    __table_args__ = (Index("my_foods_one_name", "user_id", func.lower(name), unique=True),)


class SleepLog(Owned, Base):
    __tablename__ = "sleep_logs"

    id = Column(Integer, primary_key=True)
    date = Column(Date, nullable=False)  # the day you woke up
    bed_time = Column(Time, nullable=False)
    wake_time = Column(Time, nullable=False)
    hours = Column(Float, nullable=False)  # worked out by the backend
    quality = Column(Integer, nullable=False)  # 1 (bad) to 5 (great)
    notes = Column(String)


class Subject(Owned, Base):
    __tablename__ = "subjects"

    id = Column(Integer, primary_key=True)
    name = Column(String, nullable=False)
    exam_date = Column(Date)  # empty if there is no exam

    __table_args__ = (Index("subjects_one_name", "user_id", "name", unique=True),)


class Settings(Owned, Base):
    __tablename__ = "settings"

    id = Column(Integer, primary_key=True)  # everybody has one row
    weight_kg = Column(Float)
    height_cm = Column(Float)  # newer than the table, see add_new_columns in database.py

    __table_args__ = (Index("settings_one_row", "user_id", unique=True),)


class Targets(Owned, Base):
    __tablename__ = "targets"

    id = Column(Integer, primary_key=True)  # one row, like settings
    study_minutes = Column(Integer)
    protein_g = Column(Integer)
    calories = Column(Integer)
    sleep_hours = Column(Float)

    __table_args__ = (Index("targets_one_row", "user_id", unique=True),)


class DailyTask(Owned, Base):
    __tablename__ = "daily_tasks"

    id = Column(Integer, primary_key=True)
    date = Column(Date, nullable=False)  # the day this task is for
    title = Column(String, nullable=False)
    done = Column(Boolean, nullable=False, default=False)


class FunItem(Owned, Base):
    __tablename__ = "fun_items"

    id = Column(Integer, primary_key=True)
    title = Column(String, nullable=False)
    kind = Column(String, nullable=False)  # "movie" or "game"
    status = Column(String, nullable=False, default="want")  # "want", "playing" or "done"
    minutes = Column(Integer, nullable=False)  # how long the movie is, or how long you play in one go
    mood = Column(String)  # for example "funny" or "mind-bending"
    rating = Column(Integer)  # 1 to 5 stars, once you have finished it
    progress = Column(Integer, nullable=False, default=0)  # for games: 0 to 100 percent


class Todo(Owned, Base):
    __tablename__ = "todos"

    id = Column(Integer, primary_key=True)
    text = Column(String, nullable=False)
    done = Column(Boolean, nullable=False, default=False)
    date = Column(Date, nullable=False)  # the day you want to do it
    created_at = Column(DateTime(timezone=True), nullable=False)


# One row for each set you do. The older "workouts" table has one row for a whole exercise
class WorkoutSet(Owned, Base):
    __tablename__ = "workout_sets"

    id = Column(Integer, primary_key=True)
    workout_date = Column(Date, nullable=False)
    exercise = Column(String, nullable=False)
    set_number = Column(Integer, nullable=False)  # 1, 2, 3... counted by the backend
    reps = Column(Integer, nullable=False)
    weight_kg = Column(Float)  # empty means no weight used
    created_at = Column(DateTime(timezone=True), nullable=False)
