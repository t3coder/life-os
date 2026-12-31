# The routes for the accounts. The work itself is in accounts.py, two_step.py and passkeys.py.
#
# A route with get_any_login also works while the app is locked or while the code is still missing,
# and a route with need_confirmed only works if you showed a few minutes ago that it is really you

from datetime import date as DateType
from datetime import datetime, timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, BackgroundTasks, Depends, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

import accounts
from access import KEY_COOKIE, forget_key, get_any_login, get_login, get_open_db, get_visit, set_cookies
from accounts import AccountProblem, Visit, need_confirmed
from config import ORIGINS, SITE
from demo import fill_demo
from mail import can_mail, send_mail
from models import BackupCode, Login, Passkey, User
from passkeys import ask_for_new, ask_who, get_passkeys, read_answer, read_new, read_question
from security_log import KINDS, forget_warnings, get_events, get_now, get_warnings, note
from two_step import count_backup_codes, hash_code, is_right_app_code, make_backup_codes, start_app

router = APIRouter()
PAGE = SITE or ORIGINS[0]  # for the links in an email

Email = Annotated[str, Field(max_length=200, pattern=r"^\s*[^@\s]+@[^@\s]+\.[^@\s]+\s*$")]
Text = Annotated[str, Field(max_length=200)]


# ---------- Emails ----------

def tell(user, kind, visit, tasks):
    if user.is_demo or not user.email_ok:
        return  # only to an address that is really theirs
    tasks.add_task(send_mail, user.email, f"Tracko: {KINDS[kind][0].lower()}", [
        f"{KINDS[kind][0]}: {visit.device} ({visit.place}), {datetime.now():%d %B, %H:%M}.",
        f"Was that you? Then there is nothing to do. If not, open {PAGE} and change your password in Settings, under Security.",
    ])


def mail_check_link(email, key, tasks):
    tasks.add_task(send_mail, email, "Tracko: is this your email address?", [
        "Click this link to say yes. It works for a day.", f"{PAGE}/#check-email={key}", "Not you? Then you can throw this email away.",
    ])


# ---------- Getting in ----------

class SignUp(BaseModel):
    email: Email
    password: Text


# Not the same rules as SignUp. A wrong email or password only gets "wrong", and no hints
class LogIn(BaseModel):
    email: Text
    password: Text


class EntryOut(BaseModel):
    email: str
    is_demo: bool
    step: Literal["", "app", "email"] = ""  # not empty: now a code from here


def answer(entry, response, needs_code=False):
    days = accounts.LOGIN_DAYS if not entry.user.is_demo else 1
    set_cookies(response, entry, days)
    return {"email": entry.user.email, "is_demo": entry.user.is_demo, "step": entry.user.two_step if needs_code else ""}


# What the login page can offer
@router.get("/options")
def read_options():
    return {"mail": can_mail()}


@router.post("/sign-up", response_model=EntryOut, status_code=201)
def create_account(
    data: SignUp, response: Response, tasks: BackgroundTasks,
    visit: Visit = Depends(get_visit), db: Session = Depends(get_open_db),
):
    entry = accounts.sign_up(data.email, data.password, visit, db)
    if can_mail():
        mail_check_link(entry.user.email, accounts.make_one_time("email", entry.user.id, 24 * 60, db, about=entry.user.email), tasks)
    return answer(entry, response)


@router.post("/log-in", response_model=EntryOut)
def open_account(
    data: LogIn, response: Response, tasks: BackgroundTasks,
    visit: Visit = Depends(get_visit), db: Session = Depends(get_open_db),
):
    entry = accounts.log_in(data.email, data.password, visit, db)
    needs_code = bool(entry.user.two_step)
    if entry.user.two_step == "email":
        mail_code(entry.user, tasks, db)
    if entry.is_new_device:
        tell(entry.user, "new-device", visit, tasks)
    return answer(entry, response, needs_code)


def mail_code(user, tasks, db):
    code = accounts.make_mail_code(user, db)
    tasks.add_task(send_mail, user.email, f"Tracko: {code} is your code", [
        f"Your code is {code}. It works once, for {accounts.CODE_MINUTES} minutes.",
        "Didn't you log in? Then somebody knows your password. Change it.",
    ])


class Code(BaseModel):
    code: str = Field(min_length=1, max_length=40)


@router.post("/second-step", response_model=EntryOut)
def finish_login(
    data: Code, response: Response, tasks: BackgroundTasks, login: Login = Depends(get_any_login),
    visit: Visit = Depends(get_visit), db: Session = Depends(get_open_db),
):
    entry = accounts.do_second_step(login, data.code, visit, db)
    if entry.is_new_device:
        tell(entry.user, "new-device", visit, tasks)
    return answer(entry, response)


# A new code by email, for the second step or for "it is really me"
@router.post("/mail-code", status_code=204)
def send_code(tasks: BackgroundTasks, login: Login = Depends(get_any_login), db: Session = Depends(get_open_db)):
    user = db.get(User, login.user_id)
    if user.two_step != "email":
        raise AccountProblem("This account doesn't get codes by email")
    mail_code(user, tasks, db)


# today is the date in the browser. In America it can still be yesterday, and the demo must have things for today
class DemoStart(BaseModel):
    today: DateType | None = None


@router.post("/demo", response_model=EntryOut, status_code=201)
def open_demo(data: DemoStart, response: Response, visit: Visit = Depends(get_visit), db: Session = Depends(get_open_db)):
    today = DateType.today()
    if data.today and abs(data.today - today) <= timedelta(days=1):
        today = data.today
    return answer(accounts.start_demo(visit, lambda mine: fill_demo(mine, today), db), response)


@router.post("/log-out", status_code=204)
def close_account(request: Request, response: Response, db: Session = Depends(get_open_db)):
    accounts.log_out(request.cookies.get(KEY_COOKIE, ""), db)
    forget_key(response)


# ---------- A new password without the old one ----------

class Forgot(BaseModel):
    email: Email


# The answer is always the same, so nobody can find out who has an account
@router.post("/forgot-password", status_code=204)
def forgot_password(
    data: Forgot, tasks: BackgroundTasks, visit: Visit = Depends(get_visit), db: Session = Depends(get_open_db)
):
    if not can_mail():
        raise AccountProblem("This Tracko can't send emails yet. Ask the person who runs it", 503)
    accounts.mail_places.start(visit.address)
    accounts.mails.start(data.email.strip().lower())
    user = accounts.find_user(data.email, db)
    key = accounts.make_one_time("password" if user else "nobody", user and user.id, 30, db)
    if user:
        tasks.add_task(send_mail, user.email, "Tracko: choose a new password", [
            "Click this link to choose a new password. It works once, for 30 minutes.", f"{PAGE}/#new-password={key}",
            "Didn't you ask for this? Then you can throw this email away. Your password is still the same.",
        ])


class NewPassword(BaseModel):
    key: Text
    password: Text


@router.post("/new-password", status_code=204)
def choose_password(
    data: NewPassword, tasks: BackgroundTasks, visit: Visit = Depends(get_visit), db: Session = Depends(get_open_db)
):
    accounts.wrong_places.start(visit.address)
    user = accounts.reset_password(data.key, data.password, visit, db)
    accounts.wrong_places.take_back(visit.address)
    tell(user, "password-reset", visit, tasks)


class EmailKey(BaseModel):
    key: Text


@router.post("/check-email", status_code=204)
def check_email(data: EmailKey, visit: Visit = Depends(get_visit), db: Session = Depends(get_open_db)):
    accounts.wrong_places.start(visit.address)
    found = accounts.use_one_time("email", data.key, db)
    user = db.get(User, found[0]) if found else None
    if user is None:
        raise AccountProblem("This link is too old, or it was used already. You can ask for a new one in Settings")
    accounts.wrong_places.take_back(visit.address)
    owner = accounts.find_user(found[1], db)
    if owner and owner.id != user.id:
        raise AccountProblem("There is already another account with this email", 409)
    if user.email != found[1]:
        user.email = found[1]
        note("email", user.id, visit, db)
    user.email_ok = True
    db.commit()


# ---------- Your account ----------

class AccountOut(BaseModel):
    email: str
    is_demo: bool
    email_ok: bool
    can_mail: bool
    two_step: str
    codes_left: int
    passkeys: int
    has_pin: bool
    lock_minutes: int | None
    is_locked: bool
    warnings: list[dict]


# The page asks this when it opens. Once a day the browser gets a new key here
@router.get("/account", response_model=AccountOut)
def read_account(
    response: Response, login: Login = Depends(get_any_login), visit: Visit = Depends(get_visit), db: Session = Depends(get_open_db)
):
    if login.needs_code:
        raise AccountProblem("Type the code first", 401, "code")
    user = db.get(User, login.user_id)
    key = accounts.renew_key(login, db)
    if key:
        days = (accounts.read_time(login.ends_at) - get_now()).days
        set_cookies(response, accounts.Entry(user, key, ""), max(1, days))
    return {
        "email": user.email, "is_demo": user.is_demo, "email_ok": user.email_ok, "can_mail": can_mail(),
        "two_step": user.two_step, "codes_left": count_backup_codes(user, db), "passkeys": len(get_passkeys(user.id, db)),
        "has_pin": bool(user.pin_hash), "lock_minutes": user.lock_minutes, "is_locked": login.is_locked,
        "warnings": [] if login.is_locked else get_warnings(user.id, visit, db),
    }


class Confirm(BaseModel):
    password: Text
    code: str = Field(default="", max_length=40)


@router.post("/confirm", status_code=204)
def confirm(data: Confirm, login: Login = Depends(get_login), visit: Visit = Depends(get_visit), db: Session = Depends(get_open_db)):
    accounts.confirm(login, data.password, data.code, visit, db)


class PasswordChange(BaseModel):
    password: Text


@router.post("/password", status_code=204)
def change_password(
    data: PasswordChange, response: Response, tasks: BackgroundTasks, login: Login = Depends(get_login),
    visit: Visit = Depends(get_visit), db: Session = Depends(get_open_db),
):
    key = accounts.change_password(login, data.password, visit, db)
    user = db.get(User, login.user_id)
    set_cookies(response, accounts.Entry(user, key, ""), accounts.LOGIN_DAYS)
    tell(user, "password", visit, tasks)


class EmailChange(BaseModel):
    email: Email


# With email on, the new address only counts after a click on the link in it
@router.post("/email")
def change_email(
    data: EmailChange, tasks: BackgroundTasks, login: Login = Depends(get_login),
    visit: Visit = Depends(get_visit), db: Session = Depends(get_open_db),
):
    need_confirmed(login)
    user, email = db.get(User, login.user_id), data.email.strip().lower()
    owner = accounts.find_user(email, db)
    if owner and owner.id != user.id:
        raise AccountProblem("There is already another account with this email", 409)
    if can_mail():
        accounts.mails.start(f"change {user.id}")
        mail_check_link(email, accounts.make_one_time("email", user.id, 24 * 60, db, about=email), tasks)
        return {"sent": True}
    if user.two_step == "email":
        raise AccountProblem("Turn off the two-step login first, because it uses this address")
    user.email, user.email_ok = email, False
    note("email", user.id, visit, db)
    db.commit()
    return {"sent": False}


# The link again, for an address that isn't checked yet
@router.post("/email/again", status_code=204)
def send_link_again(tasks: BackgroundTasks, login: Login = Depends(get_login), db: Session = Depends(get_open_db)):
    user = db.get(User, login.user_id)
    if user.is_demo or not can_mail():
        raise AccountProblem("There is no email to send")
    accounts.mails.start(f"change {user.id}")
    mail_check_link(user.email, accounts.make_one_time("email", user.id, 24 * 60, db, about=user.email), tasks)


class AccountDelete(BaseModel):
    word: str = Field(max_length=20)


@router.post("/delete-account", status_code=204)
def delete_account(data: AccountDelete, response: Response, login: Login = Depends(get_login), db: Session = Depends(get_open_db)):
    need_confirmed(login)
    if data.word != "DELETE":
        raise AccountProblem("Type DELETE in capital letters. Nothing was deleted")
    accounts.delete_users([login.user_id], db)
    forget_key(response)


# ---------- The two-step login ----------

# With an app: this gives the secret to scan. With email: you get a code. Nothing changes until /two-step/on
class StepStart(BaseModel):
    kind: Literal["app", "email"]


@router.post("/two-step/start")
def start_two_step(data: StepStart, tasks: BackgroundTasks, login: Login = Depends(get_login), db: Session = Depends(get_open_db)):
    need_confirmed(login)
    user = db.get(User, login.user_id)
    if user.two_step:
        raise AccountProblem("The two-step login is on already. Turn it off first")
    if data.kind == "app":
        return start_app(user, db)
    if not (can_mail() and user.email_ok):
        raise AccountProblem("First click the link that we sent to your email address")
    mail_code(user, tasks, db)
    return {}


class StepOn(BaseModel):
    kind: Literal["app", "email"]
    code: str = Field(max_length=20)


@router.post("/two-step/on")
def turn_on_two_step(
    data: StepOn, tasks: BackgroundTasks, login: Login = Depends(get_login),
    visit: Visit = Depends(get_visit), db: Session = Depends(get_open_db),
):
    need_confirmed(login)
    user, digits = db.get(User, login.user_id), "".join(data.code.split())
    if user.two_step:
        raise AccountProblem("The two-step login is on already")
    accounts.wrong_codes.start(user.id)
    if data.kind == "app":
        is_right = is_right_app_code(user, digits, db)
    else:
        is_right = user.email_ok and accounts.use_one_time("code", hash_code(f"{user.id} {digits}"), db) is not None
    if not is_right:
        raise AccountProblem("That code isn't right. Is the clock of your phone right? Type the newest one")
    accounts.wrong_codes.take_back(user.id)
    user.two_step = data.kind
    codes = make_backup_codes(user, db)
    accounts.log_out_others(login, db)
    note("two-step-on", user.id, visit, db)
    db.commit()
    tell(user, "two-step-on", visit, tasks)
    return {"codes": codes}


@router.post("/two-step/off", status_code=204)
def turn_off_two_step(
    tasks: BackgroundTasks, login: Login = Depends(get_login), visit: Visit = Depends(get_visit), db: Session = Depends(get_open_db)
):
    need_confirmed(login)
    user = db.get(User, login.user_id)
    forget_two_step(user, db)
    note("two-step-off", user.id, visit, db)
    db.commit()
    tell(user, "two-step-off", visit, tasks)


def forget_two_step(user, db):
    user.two_step, user.app_secret, user.app_last = "", None, 0
    db.query(BackupCode).filter(BackupCode.user_id == user.id).delete()


@router.post("/two-step/codes")
def new_codes(login: Login = Depends(get_login), visit: Visit = Depends(get_visit), db: Session = Depends(get_open_db)):
    need_confirmed(login)
    user = db.get(User, login.user_id)
    if not user.two_step:
        raise AccountProblem("Turn on the two-step login first")
    codes = make_backup_codes(user, db)
    note("new-codes", user.id, visit, db)
    db.commit()
    return {"codes": codes}


# ---------- Fingerprint, face or security key ----------

class Credential(BaseModel):
    credential: dict


# Checks a fingerprint answer: did we ask this, and is the signature right? Gives back the user.
# user_id: who it has to be, if you are logged in already. Then a wrong one is 400 and not 401, see check_code
def check_passkey(credential, visit, db, user_id=None):
    status = 401 if user_id is None else 400
    accounts.wrong_places.start(visit.address)
    question = read_question(credential)
    found = accounts.use_one_time("passkey", question, db)
    user, is_copy = read_answer(credential, question, db) if found else (None, False)
    if user is None or (user_id is not None and user.id != user_id):
        raise AccountProblem("That didn't work. Try again, or use your password", status)
    if is_copy:
        note("copied-passkey", user.id, visit, db)
        db.commit()
        raise AccountProblem("This key was used somewhere else in the meantime. Use your password", status)
    accounts.wrong_places.take_back(visit.address)
    db.commit()
    return user


# The question. For logging in, for "it is really me", and for the app lock
@router.post("/passkey/ask")
def ask_passkey(visit: Visit = Depends(get_visit), db: Session = Depends(get_open_db)):
    accounts.questions.start(visit.address)
    options, question = ask_who()
    accounts.make_one_time("passkey", None, 5, db, key=question)
    return options


@router.post("/passkey/log-in", response_model=EntryOut)
def log_in_with_passkey(
    data: Credential, response: Response, tasks: BackgroundTasks,
    visit: Visit = Depends(get_visit), db: Session = Depends(get_open_db),
):
    user = check_passkey(data.credential, visit, db)
    entry = accounts.start_login(user, visit, db)
    if entry.is_new_device:
        tell(entry.user, "new-device", visit, tasks)
    return answer(entry, response)


@router.post("/passkey/confirm", status_code=204)
def confirm_with_passkey(
    data: Credential, login: Login = Depends(get_login), visit: Visit = Depends(get_visit), db: Session = Depends(get_open_db)
):
    check_passkey(data.credential, visit, db, login.user_id)
    login.confirmed_at = get_now()
    db.commit()


@router.post("/passkeys/start")
def start_passkey(login: Login = Depends(get_login), db: Session = Depends(get_open_db)):
    need_confirmed(login)
    user = db.get(User, login.user_id)
    if len(get_passkeys(user.id, db)) >= 10:
        raise AccountProblem("You have 10 already. Remove one first")
    options, question = ask_for_new(user, db)
    accounts.make_one_time("new-passkey", user.id, 5, db, key=question)
    return options


@router.post("/passkeys", status_code=201)
def add_passkey(
    data: Credential, tasks: BackgroundTasks, login: Login = Depends(get_login),
    visit: Visit = Depends(get_visit), db: Session = Depends(get_open_db),
):
    need_confirmed(login)
    question = read_question(data.credential)
    found = accounts.use_one_time("new-passkey", question, db)
    key = read_new(data.credential, question) if found and found[0] == login.user_id else None
    if key is None or db.query(Passkey).filter(Passkey.credential_id == key.credential_id).first():
        raise AccountProblem("That didn't work. Try again")
    key.user_id, key.name, key.made_at = login.user_id, visit.device, get_now()
    db.add(key)
    note("passkey-on", login.user_id, visit, db)
    db.commit()
    tell(db.get(User, login.user_id), "passkey-on", visit, tasks)
    return {"id": key.id, "name": key.name}


@router.get("/passkeys")
def list_passkeys(login: Login = Depends(get_login), db: Session = Depends(get_open_db)):
    return [{"id": key.id, "name": key.name, "made_at": key.made_at} for key in get_passkeys(login.user_id, db)]


@router.delete("/passkeys/{id}", status_code=204)
def remove_passkey(
    id: int, tasks: BackgroundTasks, login: Login = Depends(get_login),
    visit: Visit = Depends(get_visit), db: Session = Depends(get_open_db),
):
    need_confirmed(login)
    if db.query(Passkey).filter(Passkey.id == id, Passkey.user_id == login.user_id).delete() == 0:
        raise AccountProblem("That one is gone already", 404)
    note("passkey-off", login.user_id, visit, db)
    db.commit()
    tell(db.get(User, login.user_id), "passkey-off", visit, tasks)


# ---------- The app lock ----------

class PinIn(BaseModel):
    pin: str | None = Field(default=None, max_length=20)  # empty: keep the PIN, and only change the minutes
    minutes: Literal[1, 5, 15, 60] | None = 5  # None: only when you press Lock


@router.post("/pin", status_code=204)
def save_pin(data: PinIn, login: Login = Depends(get_login), visit: Visit = Depends(get_visit), db: Session = Depends(get_open_db)):
    accounts.set_pin(login, data.pin, data.minutes, visit, db)


@router.post("/pin/remove", status_code=204)
def delete_pin(login: Login = Depends(get_login), visit: Visit = Depends(get_visit), db: Session = Depends(get_open_db)):
    accounts.remove_pin(login, visit, db)


@router.post("/lock", status_code=204)
def lock(login: Login = Depends(get_login), db: Session = Depends(get_open_db)):
    accounts.lock_app(login, db)


class Unlock(BaseModel):
    pin: str = Field(max_length=20)


@router.post("/unlock", status_code=204)
def unlock(data: Unlock, login: Login = Depends(get_any_login), visit: Visit = Depends(get_visit), db: Session = Depends(get_open_db)):
    if not login.needs_code:
        accounts.unlock_app(login, data.pin, visit, db)


@router.post("/passkey/unlock", status_code=204)
def unlock_with_passkey(
    data: Credential, login: Login = Depends(get_any_login), visit: Visit = Depends(get_visit), db: Session = Depends(get_open_db)
):
    if not login.needs_code:
        check_passkey(data.credential, visit, db, login.user_id)
        accounts.open_lock(login, db)


# ---------- Your devices, and what happened ----------

@router.get("/logins")
def list_logins(login: Login = Depends(get_login), db: Session = Depends(get_open_db)):
    logins = db.query(Login).filter(Login.user_id == login.user_id, Login.needs_code.is_(False)).order_by(Login.used_at.desc())
    return [
        {"id": one.id, "device": one.device, "place": one.place, "used_at": accounts.read_time(one.used_at), "is_this": one.id == login.id}
        for one in logins
    ]


@router.delete("/logins/{id}", status_code=204)
def end_login(id: int, login: Login = Depends(get_login), visit: Visit = Depends(get_visit), db: Session = Depends(get_open_db)):
    if db.query(Login).filter(Login.id == id, Login.user_id == login.user_id, Login.id != login.id).delete() == 0:
        raise AccountProblem("That device is logged out already", 404)
    note("log-out-device", login.user_id, visit, db)
    db.commit()


@router.post("/logins/end-others")
def end_other_logins(login: Login = Depends(get_login), visit: Visit = Depends(get_visit), db: Session = Depends(get_open_db)):
    count = accounts.log_out_others(login, db)
    if count:
        note("log-out-device", login.user_id, visit, db)
    db.commit()
    return {"ended": count}


@router.get("/security-events")
def list_events(login: Login = Depends(get_login), db: Session = Depends(get_open_db)):
    return get_events(login.user_id, db)


@router.post("/security-events/seen", status_code=204)
def see_warnings(login: Login = Depends(get_login), db: Session = Depends(get_open_db)):
    forget_warnings(login.user_id, db)
