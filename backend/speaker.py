# Reads a reply of the AI chat aloud with a natural voice, on Groq. It is the opposite of voice.py.
# The sound goes straight to the page. It is never saved

import logging
import os
from typing import Literal

import httpx

from assistant import AssistantFailed, say_wait

GROQ_SPEECH_URL = "https://api.groq.com/openai/v1/audio/speech"
SPEECH_MODEL = "canopylabs/orpheus-v1-english"
MOST_LETTERS = 200  # Groq doesn't take more at once. The page cuts long replies in pieces (speechText.js)

Speaker = Literal["hannah", "diana", "autumn"]

# These messages show up in the backend window. They never contain a key
log = logging.getLogger("uvicorn.error")


# Gives back the sound, as a wav file
def say_aloud(text, speaker):
    key = os.getenv("GROQ_API_KEY")
    if not key:
        raise AssistantFailed("GROQ_API_KEY is missing. Add it to backend/.env and restart the backend")

    try:
        with httpx.Client(timeout=20) as client:
            response = client.post(
                GROQ_SPEECH_URL,
                headers={"Authorization": f"Bearer {key}"},
                json={"model": SPEECH_MODEL, "voice": speaker, "input": text, "response_format": "wav"},
            )
        response.raise_for_status()
        if not response.content:
            raise AssistantFailed("The natural voice sent no sound")
        return response.content
    except httpx.HTTPStatusError as error:
        status = error.response.status_code
        log.warning("Speaker: Groq answered with error %s", status)
        if status == 429:
            wait = say_wait(error.response.headers.get("retry-after"))
            raise AssistantFailed(f"The natural voice is busy, try again in {wait}")
        # Groq wants you to say yes to the terms of this voice once, on its website
        if "terms" in error.response.text.lower():
            raise AssistantFailed("Accept the terms of the Orpheus voice on console.groq.com first")
        raise AssistantFailed("The natural voice isn't working right now")
    except httpx.HTTPError as error:
        log.warning("Speaker: could not reach Groq (%s)", type(error).__name__)
        raise AssistantFailed("Could not reach the natural voice. Check your internet")
