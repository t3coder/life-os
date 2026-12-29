# Turns what you said into text, with Whisper on Groq. The AI chat uses it when you tap the mic.
# The sound only stays in memory for a moment. It is never saved in a file or in the database

import logging
import os
from difflib import get_close_matches

import httpx

from assistant import AssistantFailed, say_wait
from models import Subject, Workout, WorkoutSet

GROQ_AUDIO_URL = "https://api.groq.com/openai/v1/audio/transcriptions"
VOICE_MODEL = "whisper-large-v3"
MOST_BYTES = 5 * 1024 * 1024  # 5 MB

# The kinds of sound that browsers record, and what a file with that sound is called
FILE_NAMES = {
    "audio/webm": "voice.webm",
    "audio/mp4": "voice.mp4",
    "audio/ogg": "voice.ogg",
    "audio/mpeg": "voice.mp3",
    "audio/wav": "voice.wav",
}

# Whisper copies the style and the spelling of this text. So it is a normal sentence, and not a list
EXAMPLE = "I ate 100 grams of paneer and two chapatis, then did 3 sets of 10 push ups and studied for one hour."

# Exercises with the right spelling, to find the typing mistakes in yours
EXERCISES = ["push ups", "bench press"]

# How sure Whisper must be, for each part of the recording. It gives two numbers:
#   no_speech_prob: 0 is surely a voice, and 1 is surely no voice
#   avg_logprob: 0 is very sure of the words, and -1 is not sure at all
# I measured these. Real words got up to 0.18 and down to -0.79 (a short "Hi"), but never both at once.
# Silence got 0.54 with -0.81, and 0.18 with -0.91
MOST_NO_SPEECH = 0.5
LEAST_SURE = -1

# These messages show up in the backend window. They never contain a key
log = logging.getLogger("uvicorn.error")


# ["CN", "DBMS", "TOC"] to "CN, DBMS and TOC"
def join_names(names):
    return " and ".join([", ".join(names[:-1]), names[-1]]) if len(names) > 1 else names[0]


# "puhs ups" is a typing mistake. Whisper would copy it, so it must not be in the prompt
def is_typing_mistake(name):
    close = get_close_matches(name.lower(), EXERCISES, cutoff=0.8)
    return bool(close) and close[0] != name.lower()


# The example, and a second sentence with your own names, so Whisper spells them the same way
def make_prompt(db):
    subjects = [name.strip()[:40] for (name,) in db.query(Subject.name).order_by(Subject.id)]
    exercises = [name.strip()[:40] for (name,) in db.query(WorkoutSet.exercise).union(db.query(Workout.exercise))]
    subjects = [name for name in subjects if name]
    exercises = [name for name in exercises if name and not is_typing_mistake(name)]

    # Whisper only reads the last part of a long prompt, so don't use too many names
    parts = []
    if subjects:
        parts.append(f"my subjects are {join_names(subjects[:10])}")
    if exercises:
        parts.append(f"my exercises are {join_names(exercises[:15])}")
    if not parts:
        return EXAMPLE
    second = " and ".join(parts)
    return f"{EXAMPLE} {second[0].upper()}{second[1:]}."


# With silence or noise, Whisper still writes something, like "Thank you" or words in another language.
# This tells if one part of the recording is like that
def is_unclear(part):
    no_speech, sure = part["no_speech_prob"], part["avg_logprob"]
    if no_speech > MOST_NO_SPEECH or sure < LEAST_SURE:
        return True
    return no_speech > 0.15 and sure < -0.7  # not very bad, but both at once


# sound is the recording itself, and kind says what it is, for example "audio/webm".
# Gives back what you said, or "" if it wasn't clear enough
def write_down(sound, kind, db):
    key = os.getenv("GROQ_API_KEY")
    if not key:
        raise AssistantFailed("GROQ_API_KEY is missing. Add it to backend/.env and restart the backend")

    try:
        with httpx.Client(timeout=30) as client:
            response = client.post(
                GROQ_AUDIO_URL,
                headers={"Authorization": f"Bearer {key}"},
                files={"file": (FILE_NAMES[kind], sound, kind)},
                data={
                    "model": VOICE_MODEL,
                    "language": "en",
                    "temperature": "0",
                    "response_format": "verbose_json",  # with how sure it is
                    "prompt": make_prompt(db),
                },
            )
        response.raise_for_status()
        parts = response.json()["segments"]
        text = "".join(part["text"] for part in parts if not is_unclear(part)).strip()
        # Noise is often only a dot. That is not a word
        return text if any(letter.isalnum() for letter in text) else ""
    except httpx.HTTPStatusError as error:
        status = error.response.status_code
        log.warning("Voice: Groq answered with error %s", status)
        if status == 429:
            wait = say_wait(error.response.headers.get("retry-after"))
            raise AssistantFailed(f"Voice is busy, try again in {wait}. You can still type")
        if status == 400:
            raise AssistantFailed("I couldn't read that recording. Try again, or type it")
        if status >= 500:
            raise AssistantFailed("Voice isn't working right now. You can still type")
        raise AssistantFailed(f"Groq said no (error {status}). Check GROQ_API_KEY")
    except httpx.HTTPError as error:
        log.warning("Voice: could not reach Groq (%s)", type(error).__name__)
        raise AssistantFailed("Could not reach the AI. Check your internet")
    except (KeyError, AttributeError, TypeError, ValueError):
        log.warning("Voice: could not read the answer from Groq")
        raise AssistantFailed("I couldn't understand that. Try again, or type it")
