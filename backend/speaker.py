# Reads a reply of the AI chat aloud with a natural voice, on Groq. It is the opposite of voice.py.
# The sound goes straight to the page. It is never saved

import logging
from typing import Literal

import httpx

from ai_models import SPEECH_MODELS, AllFull, AssistantBusy, AssistantFailed, post, say_wait

MOST_LETTERS = 200  # Groq doesn't take more at once. The page cuts long replies in pieces (speechText.js)

Speaker = Literal["hannah", "diana", "autumn"]

# These messages show up in the backend window. They never contain a key
log = logging.getLogger("uvicorn.error")


# Gives back the sound, as a wav file
def say_aloud(text, speaker):
    def make(model):
        return {"json": {"model": model, "voice": speaker, "input": text, "response_format": "wav"}}

    try:
        response = post("audio/speech", SPEECH_MODELS, make, patience=0)  # the voice of the browser is there already
        if not response.content:
            raise AssistantFailed("The natural voice sent no sound")
        return response.content
    except AllFull as full:
        raise AssistantBusy(f"The natural voice is busy, try again in {say_wait(full.seconds)}")
    except httpx.HTTPStatusError as error:
        log.warning("Speaker: Groq answered with error %s", error.response.status_code)
        # Groq wants you to say yes to the terms of this voice once, on its website
        if "terms" in error.response.text.lower():
            raise AssistantFailed("Accept the terms of the Orpheus voice on console.groq.com first")
        raise AssistantFailed("The natural voice isn't working right now")
    except httpx.HTTPError as error:
        log.warning("Speaker: could not reach Groq (%s)", type(error).__name__)
        raise AssistantFailed("Could not reach the natural voice. Check your internet")
