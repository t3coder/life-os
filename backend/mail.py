# Sends emails: the link for a new password, the link that checks an email address, codes and warnings.
# Brevo does the sending. Without a key for it, on your own computer, the email is shown in the backend window.
# Online without a key there is no email at all, and the page doesn't offer the things that need it

import logging
import os

import httpx

from config import IS_ONLINE

BREVO_URL = "https://api.brevo.com/v3/smtp/email"

log = logging.getLogger("uvicorn.error")


# MAIL_FROM must be a real address. So a word like "later" also counts as "there is no email yet"
def has_key():
    return bool(os.getenv("BREVO_API_KEY", "").strip()) and "@" in os.getenv("MAIL_FROM", "")


def can_mail():
    return has_key() or not IS_ONLINE


# lines is a list of sentences. Always runs after the answer went out (BackgroundTasks), so nobody
# can tell from how long an answer takes if there is an account with that email
def send_mail(to, subject, lines):
    text = "\n\n".join([*lines, "Tracko"])
    if not has_key():
        if not IS_ONLINE:  # never online: the text can have a secret link in it
            print(f"\n--- An email to {to}: {subject} ---\n{text}\n---\n", flush=True)
        return
    try:
        with httpx.Client(timeout=15) as client:
            response = client.post(
                BREVO_URL,
                headers={"api-key": os.environ["BREVO_API_KEY"]},
                json={
                    "sender": {"name": "Tracko", "email": os.environ["MAIL_FROM"]},
                    "to": [{"email": to}],
                    "subject": subject,
                    "textContent": text,
                },
            )
        if response.status_code >= 300:
            log.warning("Mail: Brevo answered with error %s", response.status_code)
    except httpx.HTTPError as error:
        log.warning("Mail: could not reach Brevo (%s)", type(error).__name__)
