# What happened with the accounts: logins, wrong passwords and changes. Everybody can see their own in Settings.
# The one who runs the server sees all of it, in the backend folder with the venv on:
#
#   python security_log.py        the last 50
#   python security_log.py 500    the last 500
#
# There is never a password, a code or something you logged in here. Of an internet address only the start is saved

import hashlib
import sys
from datetime import datetime, timedelta, timezone

from sqlalchemy import func

from models import SecurityEvent, User

KEEP_DAYS = 90

# What each kind means, in words for the page. True: tell the person about it the next time the app opens
KINDS = {
    "signed-up": ("Made the account", False),
    "log-in": ("Logged in", False),
    "new-device": ("Logged in on a new device", True),
    "wrong-password": ("Somebody typed a wrong password", False),
    "many-wrong": ("Many wrong tries, so logging in was paused for a while", True),
    "wrong-code": ("Somebody typed the right password, and a wrong code", True),
    "backup-code": ("Used a backup code", True),
    "password": ("Changed the password", True),
    "password-reset": ("Chose a new password with the link from the email", True),
    "password-owner": ("The owner of the server set a new password", True),
    "email": ("Changed the email address", True),
    "two-step-on": ("Turned on the two-step login", False),
    "two-step-off": ("Turned off the two-step login", True),
    "new-codes": ("Made new backup codes", True),
    "passkey-on": ("Added a fingerprint login", True),
    "passkey-off": ("Removed a fingerprint login", True),
    "pin-on": ("Set the app lock", False),
    "pin-off": ("Turned off the app lock", False),
    "wrong-pins": ("Logged out after 5 wrong PINs", True),
    "log-out-device": ("Logged out another device", False),
    "old-key": ("Logged out for safety, because an old key was used again", True),
    "copied-passkey": ("Refused a fingerprint login that looks copied", True),
    "export": ("Exported the data", False),
    "import": ("Imported a backup", False),
    "reset": ("Deleted data with Reset", False),
    "too-fast": ("Sent too many requests, so they were refused for a minute", False),
}


# Every browser remembers a random word (KnownDevice in models.py). Here is only its hash
def hash_word(visit):
    return hashlib.sha256(visit.word.encode()).hexdigest() if visit.word else None


def get_now():
    return datetime.now(timezone.utc)


# Writes one line. visit says which browser and where (accounts.py). It is saved together with the rest
def note(kind, user_id, visit, db):
    if kind not in KINDS:
        raise ValueError(kind)
    db.query(SecurityEvent).filter(SecurityEvent.at < get_now() - timedelta(days=KEEP_DAYS)).delete()
    # Somebody who tries a thousand passwords must not fill the database
    if kind.startswith("wrong") or kind == "too-fast":
        same = db.query(SecurityEvent).filter(
            SecurityEvent.kind == kind, SecurityEvent.user_id.is_(user_id) if user_id is None else SecurityEvent.user_id == user_id,
            SecurityEvent.at > get_now() - timedelta(hours=1),
        ).count()
        if same >= 20:
            return
    db.add(SecurityEvent(
        kind=kind, user_id=user_id, at=get_now(), device=visit.device, place=visit.place, word_hash=hash_word(visit)
    ))


# For Settings: what happened with this account, the newest first
def get_events(user_id, db):
    events = db.query(SecurityEvent).filter(SecurityEvent.user_id == user_id).order_by(SecurityEvent.id.desc()).limit(20)
    return [{"id": event.id, "words": KINDS[event.kind][0], "at": event.at, "device": event.device, "place": event.place} for event in events]


# The warnings you didn't see yet. Not about what happened in this same browser, because that was you
def get_warnings(user_id, visit, db):
    kinds = [kind for kind, (_, is_warning) in KINDS.items() if is_warning]
    events = db.query(SecurityEvent).filter(
        SecurityEvent.user_id == user_id, SecurityEvent.is_seen.is_(False), SecurityEvent.kind.in_(kinds),
        func.coalesce(SecurityEvent.word_hash, "") != (hash_word(visit) or "nobody"),
    ).order_by(SecurityEvent.id.desc()).limit(3)
    return [{"words": KINDS[event.kind][0], "at": event.at, "device": event.device, "place": event.place} for event in events]


def forget_warnings(user_id, db):
    db.query(SecurityEvent).filter(SecurityEvent.user_id == user_id).update({"is_seen": True})
    db.commit()


# For the owner of the server
def print_log(count, db):
    rows = db.query(SecurityEvent, User.email).outerjoin(User, User.id == SecurityEvent.user_id)
    for event, email in rows.order_by(SecurityEvent.id.desc()).limit(count).all()[::-1]:
        print(f"{event.at:%Y-%m-%d %H:%M}  {email or 'no account':30}  {KINDS[event.kind][0]}  ({event.device}, {event.place})")
    since = get_now() - timedelta(days=1)
    totals = db.query(SecurityEvent.kind, func.count()).filter(SecurityEvent.at > since).group_by(SecurityEvent.kind)
    print("\nThe last 24 hours: " + (", ".join(f"{kind} {n}" for kind, n in totals) or "nothing"))


if __name__ == "__main__":
    from sqlalchemy.orm import Session

    from database import engine

    with Session(engine) as db:
        print_log(int(sys.argv[1]) if len(sys.argv) > 1 else 50, db)
