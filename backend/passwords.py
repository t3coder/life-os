# Passwords: how they are saved, and which ones are too easy

import hashlib
import hmac
import logging
import re
import secrets
from threading import BoundedSemaphore

import httpx

LEAKED_URL = "https://api.pwnedpasswords.com/range/"
SHORTEST = 10

log = logging.getLogger("uvicorn.error")
places = BoundedSemaphore(4)  # each one needs 16 MB, so a hundred logins at once would fill the memory of the server


# The password itself is never saved. scrypt turns it into something that can't be turned back,
# and it is slow and needs a lot of memory on purpose, so guessing millions of passwords takes forever
def scrypt(password, salt):
    with places:
        return hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=5, dklen=32, maxmem=64 * 1024 * 1024)


def hash_password(password):
    salt = secrets.token_bytes(16)  # so two people with the same password still look different
    return f"{salt.hex()}:{scrypt(password, salt).hex()}"


def is_right_password(password, saved):
    salt, wanted = saved.split(":")
    return hmac.compare_digest(scrypt(password, bytes.fromhex(salt)).hex(), wanted)


NOBODY = hash_password(secrets.token_hex())  # see log_in in accounts.py


# Says what is wrong with a new password, or None. Long is what counts, so there are no rules about
# capitals and symbols: those only make people choose "Password1!"
def find_problem(password, email):
    small = password.lower()
    name = email.split("@")[0].lower()
    if len(password) < SHORTEST:
        return f"Use at least {SHORTEST} letters or numbers"
    if len(set(small)) < 4 or small in "abcdefghijklmnopqrstuvwxyz" or small in "01234567890123456789" or small in "qwertyuiopasdfghjklzxcvbnm":
        return "That password is too easy to guess"
    if (len(name) > 3 and name in small and len(small) - len(name) < 6) or re.fullmatch(r"(tracko|password|qwerty|welcome|admin)\W*\d*\W*", small):
        return "That password is too easy to guess"
    if is_leaked(password):
        return "That password was stolen from another website before, so people try it first. Choose another one"
    return None


# Have I Been Pwned has a list of 900 million stolen passwords. It never gets yours: only the first 5 letters of
# its hash go there. It answers with every hash that starts like that, and the comparing happens here
def is_leaked(password):
    digest = hashlib.sha1(password.encode(), usedforsecurity=False).hexdigest().upper()
    try:
        with httpx.Client(timeout=4) as client:
            answer = client.get(LEAKED_URL + digest[:5], headers={"Add-Padding": "true"})
        if answer.status_code != 200:
            return False
    except httpx.HTTPError as error:  # no internet is no reason to refuse you
        log.warning("Passwords: could not reach the list of stolen passwords (%s)", type(error).__name__)
        return False
    for line in answer.text.splitlines():
        rest, _, count = line.partition(":")
        if rest == digest[5:] and count.strip() != "0":  # 0 is only there to hide how many there are
            return True
    return False
