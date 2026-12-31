# Logging in with a fingerprint, a face, the PIN of Windows or a security key (the standard is called WebAuthn).
#
# Your device makes two keys that belong together. The private one never leaves it. Tracko only has the public one.
# To log in, the backend sends a random question, your device signs it after it saw your finger, and the public
# key can check that. So there is no password to steal, and it doesn't work on a website that looks like Tracko.
#
# It counts as both steps of the two-step login: something you have, and something you are

import base64
import json
import secrets
from urllib.parse import urlparse

from webauthn import (
    generate_authentication_options,
    generate_registration_options,
    options_to_json,
    verify_authentication_response,
    verify_registration_response,
)
from webauthn.helpers import base64url_to_bytes
from webauthn.helpers.exceptions import WebAuthnException
from webauthn.helpers.structs import (
    AuthenticatorSelectionCriteria,
    PublicKeyCredentialDescriptor,
    ResidentKeyRequirement,
    UserVerificationRequirement,
)

from config import ORIGINS, SITE
from models import Passkey, User

HOST = urlparse(SITE or ORIGINS[0]).hostname
ALWAYS = UserVerificationRequirement.REQUIRED  # only holding the phone is not enough, it must see your finger


def to_text(some_bytes):
    return base64.urlsafe_b64encode(some_bytes).decode().rstrip("=")


def get_passkeys(user_id, db):
    return db.query(Passkey).filter(Passkey.user_id == user_id).order_by(Passkey.id).all()


# The question for a new passkey. Gives back what the browser needs, and the random part to remember
def ask_for_new(user, db):
    user.passkey_name = user.passkey_name or secrets.token_hex(16)
    options = generate_registration_options(
        rp_id=HOST,
        rp_name="Tracko",
        user_name=user.email,
        user_id=user.passkey_name.encode(),
        authenticator_selection=AuthenticatorSelectionCriteria(
            resident_key=ResidentKeyRequirement.REQUIRED, user_verification=ALWAYS
        ),
        exclude_credentials=[
            PublicKeyCredentialDescriptor(id=base64url_to_bytes(key.credential_id)) for key in get_passkeys(user.id, db)
        ],
    )
    return json.loads(options_to_json(options)), to_text(options.challenge)


# Checks the answer. Gives back the new passkey, or None
def read_new(credential, question):
    try:
        new = verify_registration_response(
            credential=credential,
            expected_challenge=base64url_to_bytes(question),
            expected_rp_id=HOST,
            expected_origin=ORIGINS,
            require_user_verification=True,
        )
    except (WebAuthnException, ValueError, KeyError, TypeError):
        return None
    return Passkey(credential_id=to_text(new.credential_id), public_key=to_text(new.credential_public_key), uses=new.sign_count)


# The question for logging in. The device itself knows which account it is for
def ask_who():
    options = generate_authentication_options(rp_id=HOST, user_verification=ALWAYS)
    return json.loads(options_to_json(options)), to_text(options.challenge)


# The random part that this answer belongs to. The backend looks up if it really asked that
def read_question(credential):
    try:
        data = json.loads(base64url_to_bytes(credential["response"]["clientDataJSON"]))
        return str(data["challenge"])
    except (ValueError, KeyError, TypeError):
        return ""


# Checks the signature. Gives back (the user, was it a copy), and no user if anything is wrong
def read_answer(credential, question, db):
    key = db.query(Passkey).filter(Passkey.credential_id == str(credential.get("id"))).first()
    if key is None:
        return None, False
    try:
        answer = verify_authentication_response(
            credential=credential,
            expected_challenge=base64url_to_bytes(question),
            expected_rp_id=HOST,
            expected_origin=ORIGINS,
            credential_public_key=base64url_to_bytes(key.public_key),
            credential_current_sign_count=0,  # checked below, to know the difference
            require_user_verification=True,
        )
    except (WebAuthnException, ValueError, KeyError, TypeError):
        return None, False
    user = db.get(User, key.user_id)
    # The device counts how often the key was used. Most phones always say 0. If it goes down, there are two of them
    if (answer.new_sign_count or key.uses) and answer.new_sign_count <= key.uses:
        return user, True
    key.uses = answer.new_sign_count
    return user, False
