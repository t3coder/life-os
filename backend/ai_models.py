# Everything for Groq goes through here: the chat, the tips, the food lookup and the voice.
# Groq is the company that runs the AI models for us.
#
# It is free, but every model has a limit: 10 questions and 8,000 tokens a minute, and 100 questions a day.
# (A token is a piece of a word. What we send and what comes back both count.)
# So each job has a list of models. If the first one is full, the next one gets the question.

import json
import logging
import math
import os
import time

import httpx

ADDRESS = "https://api.groq.com/openai/v1"

CHAT_MODELS = ["openai/gpt-oss-120b", "openai/gpt-oss-20b", "qwen/qwen3.8-27b"]  # the smartest first
TIP_MODELS = ["openai/gpt-oss-20b", "qwen/qwen3.8-27b", "openai/gpt-oss-120b"]  # the fastest first
VOICE_MODELS = ["whisper-large-v3", "whisper-large-v3-turbo"]  # what you say becomes text
SPEECH_MODELS = ["canopylabs/orpheus-v1-english"]  # text becomes a voice

LONGEST_WAIT = 15  # seconds. If every model is full for longer than this, you get a message

# These messages show up in the backend window. They never contain a key
log = logging.getLogger("uvicorn.error")

# This connection stays open, because making a new one for every question costs up to half a second
client = httpx.Client(timeout=30, limits=httpx.Limits(keepalive_expiry=120))

room_again = {}  # for each model that is full: when it has room again


# Something went wrong, with a message that the page can show
class AssistantFailed(Exception):
    pass


# Nothing is wrong, but every model is full
class AssistantBusy(AssistantFailed):
    pass


# The same as AssistantBusy, for the code: how many seconds until the first model has room again
class AllFull(Exception):
    def __init__(self, seconds):
        super().__init__(f"Every model is full for {seconds:.0f} seconds")
        self.seconds = seconds


# 11.2 to "12 seconds"
def say_wait(seconds):
    seconds = max(1, math.ceil(seconds))
    if seconds < 100:
        return "1 second" if seconds == 1 else f"{seconds} seconds"
    return f"{math.ceil(seconds / 60)} minutes"


# Groq takes old models away now and then
def is_gone(response):
    return response.status_code in (400, 404) and any(word in response.text for word in ("decommissioned", "not_found"))


# Should another model try? It is full (429), it is gone, the question is too long for it (413), or it is broken (500 and up)
def is_out(response):
    return is_gone(response) or response.status_code in (413, 429) or response.status_code >= 500


# How many seconds to leave a model alone. Groq says so if it is full, and else 20 is a good guess
def get_wait(response):
    if is_gone(response):
        return 3600
    try:
        return max(1, float(response.headers["retry-after"]))
    except (KeyError, ValueError):
        return 20


# Sends a question to Groq, to the first model with room. make gets the name of the model, and gives back what to send.
# If all of them are full, it waits for the first one that has room again, but not longer than patience
def post(path, models, make, patience=LONGEST_WAIT):
    key = os.getenv("GROQ_API_KEY")
    if not key:
        raise AssistantFailed("GROQ_API_KEY is missing. Add it to backend/.env and restart the backend")

    give_up = time.monotonic() + patience
    response = None
    while True:
        now = time.monotonic()
        room = {model: max(now, room_again.get(model, 0)) for model in models}
        model = min(models, key=room.get)  # the first one with room, or else the one that has it soonest
        wait = room[model] - now
        if wait > 0 and room[model] > give_up:
            if response is not None and response.status_code != 429:
                response.raise_for_status()
            raise AllFull(wait)
        time.sleep(wait)

        response = send(f"{ADDRESS}/{path}", key, make(model))
        if not is_out(response):
            response.raise_for_status()
            return response
        room_again[model] = time.monotonic() + get_wait(response)
        log.warning("Groq: %s can't answer now (error %s)", model, response.status_code)


def send(url, key, question):
    headers = {"Authorization": f"Bearer {key}"}
    try:
        return client.post(url, headers=headers, **question)
    except httpx.RemoteProtocolError:  # Groq closed the open connection. The second time makes a new one
        return client.post(url, headers=headers, **question)


# One question, with an answer in JSON. shape says exactly how that must look, so we can always read it
def ask_json(models, messages, shape, most_tokens=2500):
    def make(model):
        return {"json": {
            "model": model,
            "temperature": 0,
            "reasoning_effort": "none" if model.startswith("qwen/") else "low",  # a lot of thinking makes it slow
            "max_completion_tokens": most_tokens,
            "messages": messages,
            "response_format": {
                "type": "json_schema",
                "json_schema": {"name": "answer", "strict": True, "schema": shape},
            },
        }}

    response = post("chat/completions", models, make)
    return json.loads(response.json()["choices"][0]["message"]["content"])


# Does Groq accept our key? This only asks for the list of models, so it doesn't count for the limit
def is_groq_connected():
    key = os.getenv("GROQ_API_KEY")
    if not key:
        return False
    try:
        return client.get(f"{ADDRESS}/models", headers={"Authorization": f"Bearer {key}"}, timeout=6).status_code == 200
    except (httpx.HTTPError, ValueError):  # no internet, or a key with strange letters
        return False
