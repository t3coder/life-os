# For the person who runs the server, if somebody can't get in any more. Run it in the backend folder, with the venv on:
#
#   python new_password.py you@example.com
#
# It works on the database in .env. You type the new password yourself, and it doesn't show on the screen.
# It can also turn off the two-step login, for somebody who lost the phone and the backup codes.
# Be sure that it is really them: this goes around everything else

import sys
from getpass import getpass

from sqlalchemy.orm import Session

from accounts import Visit, find_user, set_password
from database import engine
from models import BackupCode
from passwords import find_problem
from security_log import note

if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("Type it like this: python new_password.py you@example.com")
    owner = Visit("", "the server", "new_password.py", "")
    with Session(engine) as db:
        user = find_user(sys.argv[1], db)
        if user is None or user.is_demo:
            sys.exit("There is no account with that email")
        password = getpass("New password: ")
        problem = find_problem(password, user.email)
        if problem:
            sys.exit(f"{problem}. Nothing changed")
        set_password(user, password, "password-owner", owner, db)
        if user.two_step and input("The two-step login is on. Turn it off? Type yes or no: ").strip().lower() == "yes":
            user.two_step, user.app_secret, user.app_last = "", None, 0
            db.query(BackupCode).filter(BackupCode.user_id == user.id).delete()
            note("two-step-off", user.id, owner, db)
        db.commit()
    print("Done. Every device is logged out. Log in with the new password")
