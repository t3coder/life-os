# Tests for the natural voice that reads replies aloud. Run them in the backend folder, with the venv on:
#
#   python -m unittest
#
# Groq is pretend here, the same way as in test_assistant.py

import json
from unittest.mock import patch

import httpx

from test_assistant import PretendApp, RealClient  # first, because it switches to the pretend database

WAV = b"RIFF pretend sound"


class SpeakerTest(PretendApp):
    # Asks for a text to be read aloud. "groq" is the answer that the pretend Groq gives
    def speak(self, groq, **data):
        def answer(request):
            self.groq_requests.append(json.loads(request.read()))
            if isinstance(groq, Exception):
                raise groq
            return groq

        def pretend_client(**options):
            return RealClient(transport=httpx.MockTransport(answer), **options)

        with patch("httpx.Client", pretend_client):
            return self.client.post("/speak", json={"text": "Added it.", "voice": "hannah", **data})

    def test_sound_comes_back(self):
        answer = self.speak(httpx.Response(200, content=WAV), voice="diana")
        self.assertEqual((answer.status_code, answer.content), (200, WAV))
        self.assertEqual(answer.headers["content-type"], "audio/wav")
        self.assertEqual(self.groq_requests, [{
            "model": "canopylabs/orpheus-v1-english", "voice": "diana", "input": "Added it.", "response_format": "wav",
        }])

    def test_strange_requests_never_reach_groq(self):
        for data in ({"text": ""}, {"text": "   "}, {"text": "a" * 201}, {"voice": "claude"}):
            self.assertEqual(self.speak(httpx.Response(200, content=WAV), **data).status_code, 422, data)
        self.assertEqual(self.groq_requests, [])

    def test_clear_message_when_it_fails(self):
        cases = (
            (httpx.Response(429, headers={"retry-after": "20"}), "busy"),
            (httpx.Response(400, json={"error": {"code": "model_terms_required"}}), "terms"),
            (httpx.Response(500), "isn't working"),
            (httpx.Response(200, content=b""), "no sound"),
            (httpx.ConnectError("no internet"), "internet"),
        )
        for groq, words in cases:
            answer = self.speak(groq)
            self.assertEqual(answer.status_code, 502)
            self.assertIn(words, answer.json()["detail"])
