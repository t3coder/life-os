# The two-step login. It is off until you turn it on. After your password you also type a code, from
#
#   an authenticator app: the app and Tracko share a secret, and both turn it into 6 digits that change
#   every 30 seconds (the standard is called TOTP, RFC 6238)
#   or an email
#
# For when you don't have your phone there are backup codes. Each code of any kind works once

import base64
import hashlib
import hmac
import secrets
import struct
import time
from urllib.parse import quote

import segno
from cryptography.fernet import Fernet

from config import SECRET_KEY
from models import BackupCode, User

SECONDS = 30
BACKUP_CODES = 10
LETTERS = "abcdefghjkmnpqrstuvwxyz23456789"  # without the ones that look the same, like l and 1

# Locks a text with SECRET_KEY. It can only be opened with that key, and a changed text doesn't open
lock = Fernet(base64.urlsafe_b64encode(hashlib.sha256(SECRET_KEY.encode()).digest()))


# ---------- The authenticator app ----------

def make_secret():
    return base64.b32encode(secrets.token_bytes(20)).decode()


# The 6 digits for one moment. count is how many times 30 seconds it is since 1970
def make_code(secret, count):
    digest = hmac.new(base64.b32decode(secret), struct.pack(">Q", count), hashlib.sha1).digest()
    start = digest[-1] & 15
    number = struct.unpack(">I", digest[start:start + 4])[0] & 0x7FFFFFFF
    return f"{number % 1_000_000:06}"


# Saves a new secret, and gives back what the page shows. It only counts after the first right code
def start_app(user, db):
    secret = make_secret()
    user.app_secret = lock.encrypt(secret.encode()).decode()
    db.commit()
    link = f"otpauth://totp/{quote(f'Tracko:{user.email}')}?secret={secret}&issuer=Tracko"
    code = segno.make(link, error="m")
    return {
        "secret": " ".join(secret[i:i + 4] for i in range(0, len(secret), 4)),
        "squares": ["".join("1" if square else "0" for square in row) for row in code.matrix],
    }


# A code is right for its own 30 seconds, and the 30 before and after, because clocks differ a bit.
# After that code only later ones count, so somebody who saw you type it can't use it
def is_right_app_code(user, code, db):
    if not user.app_secret:
        return False
    secret = lock.decrypt(user.app_secret.encode()).decode()
    now = int(time.time()) // SECONDS
    for count in (now - 1, now, now + 1):
        if hmac.compare_digest(make_code(secret, count), code):
            # The database compares and changes it in one go. So two requests at once can't both use this code
            return db.query(User).filter(User.id == user.id, User.app_last < count).update({"app_last": count}) == 1
    return False


# ---------- Backup codes ----------

# "ab3d-9xkm-p2qr". Dashes and spaces don't matter
def clean(code):
    return "".join(letter for letter in code.lower() if letter.isalnum())


def hash_code(code):
    return hmac.new(SECRET_KEY.encode(), clean(code).encode(), hashlib.sha256).hexdigest()


# Makes 10 new ones. The old ones stop working. This is the only time that anybody can see them
def make_backup_codes(user, db):
    db.query(BackupCode).filter(BackupCode.user_id == user.id).delete()
    codes = ["-".join("".join(secrets.choice(LETTERS) for _ in range(4)) for _ in range(3)) for _ in range(BACKUP_CODES)]
    db.add_all(BackupCode(user_id=user.id, code_hash=hash_code(code)) for code in codes)
    return codes


# Deleting it says if it was there. So also two requests at once can't use the same code twice
def use_backup_code(user, code, db):
    found = db.query(BackupCode).filter(BackupCode.user_id == user.id, BackupCode.code_hash == hash_code(code))
    return found.delete() == 1


def count_backup_codes(user, db):
    return db.query(BackupCode).filter(BackupCode.user_id == user.id).count()
