# Stands in front of every route. It looks at a request before any other code does:
#
#   Did it come through our own website?      (ORIGIN_SECRET, only online)
#   Is it a page of ours that wants to change something? Another website can make your browser send a request too
#   Are there too many of them?
#   Is it too big?
#
# And it puts headers on every answer that tell the browser to be careful

import hmac
import json

from accounts import AccountProblem, Limit
from config import IS_ONLINE, ORIGIN_SECRET, ORIGINS

MOST_REQUESTS = Limit(900, 60)  # for one internet address in a minute. A whole college can share one

# How big a request can be. The routes with a file have more room
SMALL = 64 * 1024
MOST_BYTES = {"/data/check": 8 * 1024 * 1024, "/data/import": 8 * 1024 * 1024, "/transcribe": 5 * 1024 * 1024 + 1024}

HEADERS = {
    "Cache-Control": "no-store",  # your data is never kept by the browser or by something on the way
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",  # an answer is never a page
    "Cross-Origin-Resource-Policy": "same-origin",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
}
if IS_ONLINE:
    HEADERS["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"

# On your own computer only these names. So a website can't pretend that its own name is your computer
LOCAL_NAMES = {"localhost", "127.0.0.1", "testserver"}


# The internet address of the visitor. Online the website says it, and nobody can go around the website
def find_address(scope, headers):
    if IS_ONLINE and headers.get("x-forwarded-for"):
        return headers["x-forwarded-for"].split(",")[0].strip()[:60]
    return scope["client"][0] if scope.get("client") else "unknown"


def check(scope, headers):
    if scope["path"] == "/health":
        return  # Render asks this to see if the backend is awake
    if ORIGIN_SECRET and not hmac.compare_digest(headers.get("x-origin-secret", "").encode(), ORIGIN_SECRET.encode()):
        raise AccountProblem("Open Tracko on its own website", 403)
    if not IS_ONLINE and headers.get("host", "").rsplit(":", 1)[0] not in LOCAL_NAMES:
        raise AccountProblem("Open Tracko on its own website", 403)
    # A browser always says which page a change comes from, and a page can't lie about it.
    # Together with SameSite on the cookie, this stops other websites (CSRF)
    if scope["method"] not in ("GET", "HEAD") and headers.get("origin") not in ORIGINS:
        raise AccountProblem("That didn't come from Tracko", 403)
    address = find_address(scope, headers)
    try:
        MOST_REQUESTS.check(address)
    except AccountProblem:
        raise AccountProblem("That is a lot of requests. Wait a minute", 429)
    MOST_REQUESTS.add(address)


class TooBig(Exception):
    pass


class Guard:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        headers = {name.decode("latin-1").lower(): value.decode("latin-1") for name, value in scope["headers"]}
        started = False
        most = MOST_BYTES.get(scope["path"], SMALL)
        size = 0  # what really came in, because the length in the headers can be a lie

        async def send_with_headers(message):
            nonlocal started
            if size > most and not started:
                return  # the route only says "I can't read this". The real reason comes below
            if message["type"] == "http.response.start":
                started = True
                left_out = {name.lower() for name, _ in message["headers"]}
                if scope["path"] == "/docs":  # the list of routes is a real page, and only there at home (main.py)
                    left_out.add(b"content-security-policy")
                new = [(name.lower().encode(), value.encode()) for name, value in HEADERS.items()]
                message["headers"] = [*message["headers"], *(header for header in new if header[0] not in left_out)]
            await send(message)

        async def refuse(status, detail):
            nonlocal size
            size = 0
            body = json.dumps({"detail": detail}).encode()
            await send_with_headers({"type": "http.response.start", "status": status, "headers": [
                (b"content-type", b"application/json"), (b"content-length", str(len(body)).encode())
            ]})
            await send({"type": "http.response.body", "body": body})

        async def receive_a_bit():
            nonlocal size
            message = await receive()
            size += len(message.get("body", b""))
            if size > most:
                raise TooBig
            return message

        try:
            check(scope, headers)
            if headers.get("content-length", "0").isdigit() and int(headers.get("content-length", "0")) > most:
                raise TooBig
            await self.app(scope, receive_a_bit, send_with_headers)
            if size > most and not started:
                raise TooBig
        except AccountProblem as problem:
            await refuse(problem.status, str(problem))
        except TooBig:
            if not started:
                await refuse(413, "That is too big")
