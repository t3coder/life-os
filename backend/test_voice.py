# Tests for the voice part of the AI chat. Run them in the backend folder, with the venv on:
#
#   python -m unittest
#
# Groq and the database are pretend here, the same way as in test_assistant.py

import unittest
from datetime import date, datetime, timezone
from unittest.mock import patch

import httpx
from sqlalchemy.orm import Session

from test_assistant import PretendApp, RealClient  # first, because it switches to the pretend database
from models import Subject, WorkoutSet
from voice import MOST_BYTES

SOUND = b"pretend sound"


# An answer from Whisper. Each part is (text, no_speech_prob, avg_logprob)
def heard(*parts):
    segments = [{"text": text, "no_speech_prob": no_speech, "avg_logprob": sure} for text, no_speech, sure in parts]
    return httpx.Response(200, json={"text": "".join(part[0] for part in parts), "segments": segments})


FINE = heard((" hi", 0.01, -0.2))


class VoiceTest(PretendApp):
    # Sends a recording to /transcribe. "groq" is the answer that the pretend Groq gives
    def say(self, groq, sound=SOUND, kind="audio/webm;codecs=opus"):
        def answer(request):
            self.groq_requests.append(request.read())
            if isinstance(groq, Exception):
                raise groq
            return groq

        def pretend_client(**options):
            return RealClient(transport=httpx.MockTransport(answer), **options)

        with patch("httpx.Client", pretend_client):
            return self.client.post("/transcribe", content=sound, headers={"Content-Type": kind})

    def test_text_comes_back(self):
        answer = self.say(heard((" I ate 100 grams of paneer. ", 0.001, -0.2)))
        self.assertEqual((answer.status_code, answer.json()), (200, {"text": "I ate 100 grams of paneer."}))
        sent = self.groq_requests[0]
        for name, value in (("model", "whisper-large-v3"), ("language", "en"), ("temperature", "0"),
                            ("response_format", "verbose_json")):
            self.assertIn(f'name="{name}"\r\n\r\n{value}\r\n'.encode(), sent)
        for part in (SOUND, b'filename="voice.webm"', b"I ate 100 grams of paneer and two chapatis"):
            self.assertIn(part, sent)

    # These numbers are from real recordings
    def test_only_clear_words_come_back(self):
        unclear = (
            (" Thank you for watching.", 0.543, -0.81), (" I also do a lot of weight training.", 0.175, -0.91),
            (" Gràcies.", 0.1, -1.2), (" .", 0.254, -0.49), ("", 0, 0),
        )
        for part in unclear:
            answer = self.say(heard(part))
            self.assertEqual((answer.status_code, answer.json()), (200, {"text": ""}), part)
        for part in ((" Hi.", 0.043, -0.79), (" 50", 0.146, -0.67), (" Yes.", 0.179, -0.51)):
            self.assertEqual(self.say(heard(part)).json()["text"], part[0].strip())
        # Clear words, and then a silence where Whisper makes something up
        both = heard((" I ate two idli.", 0.01, -0.2), (" Thank you.", 0.7, -0.6))
        self.assertEqual(self.say(both).json()["text"], "I ate two idli.")
        self.assertEqual(self.say(httpx.Response(200, json={"text": "", "segments": []})).json(), {"text": ""})

    def test_prompt_has_my_own_words(self):
        with Session(self.engine) as db:
            db.add(Subject(name="DBMS"))
            for name in ("Deadlift", "puhs ups"):
                db.add(WorkoutSet(
                    workout_date=date.today(), exercise=name, set_number=1, reps=5, created_at=datetime.now(timezone.utc),
                ))
            db.commit()
        self.say(FINE)
        self.assertIn(b"one hour. My subjects are DBMS and my exercises are Deadlift.", self.groq_requests[0])
        self.assertNotIn(b"puhs", self.groq_requests[0])  # a typing mistake is not a word to learn

    def test_bad_recordings_never_go_to_groq(self):
        fine = FINE
        self.assertEqual(self.say(fine, sound=b"x" * (MOST_BYTES + 1)).status_code, 413)
        # The same, but now without saying how big it is
        pieces = (b"x" * 1024 * 1024 for _ in range(6))
        self.assertEqual(self.say(fine, sound=pieces).status_code, 413)
        self.assertEqual(self.say(fine, sound=b"").status_code, 422)
        self.assertEqual(self.say(fine, kind="image/png").status_code, 415)
        self.assertEqual(self.groq_requests, [])

    def test_groq_is_busy(self):
        answer = self.say(httpx.Response(429, headers={"retry-after": "7"}))
        self.assertEqual(answer.status_code, 502)
        self.assertEqual(answer.json()["detail"], "Voice is busy, try again in 7 seconds. You can still type")

    def test_groq_fails_in_other_ways(self):
        problems = (
            httpx.Response(400), httpx.Response(401), httpx.Response(500), httpx.Response(200, json={}),
            httpx.Response(200, text="nonsense"), httpx.ConnectError("no internet"),
        )
        for problem in problems:
            answer = self.say(problem)
            self.assertEqual(answer.status_code, 502)
            self.assertTrue(answer.json()["detail"])
            self.assertNotIn("secret-test-key", answer.text)


if __name__ == "__main__":
    unittest.main()
