# Tests for choosing between the AI models. Run them in the backend folder, with the venv on:
#
#   python -m unittest
#
# Groq is pretend here, and so is the time, so nothing really waits

import json
import os
import unittest
from unittest.mock import patch

import httpx

from test_assistant import pretend_internet  # first, because it switches to the pretend database
import ai_models
from ai_models import AllFull, ask_json, post, say_wait

MODELS = ["big", "small", "other"]
GONE = httpx.Response(400, json={"error": {"code": "model_decommissioned"}})


# A clock that only moves when somebody sleeps
class PretendTime:
    now = 1000.0

    def monotonic(self):
        return self.now

    def sleep(self, seconds):
        self.now += seconds


def full(seconds):
    return httpx.Response(429, headers={"retry-after": str(seconds)})


class ModelTest(unittest.TestCase):
    # answers: what each model says. A list is used up one by one, and after that the model just answers
    def setUp(self):
        self.answers, self.asked, self.time = {}, [], PretendTime()

        def answer(request):
            model = json.loads(request.content)["model"]
            self.asked.append(model)
            waiting = self.answers.get(model)
            found = waiting.pop(0) if waiting else httpx.Response(200, json={"from": model})
            if isinstance(found, Exception):
                raise found
            return found

        for pretend in (pretend_internet(answer), patch("ai_models.time", self.time), patch.dict(os.environ, GROQ_API_KEY="x")):
            pretend.__enter__()
            self.addCleanup(pretend.__exit__, None, None, None)

    def ask(self, models=MODELS, **options):
        return post("chat/completions", models, lambda model: {"json": {"model": model}}, **options).json()["from"]

    def test_the_first_one_answers(self):
        self.assertEqual([self.ask(), self.ask()], ["big", "big"])

    def test_the_next_one_answers_when_the_first_is_full(self):
        self.answers = {"big": [full(40)]}
        self.assertEqual(self.ask(), "small")
        self.assertEqual(self.ask(), "small")
        self.assertEqual(self.asked, ["big", "small", "small"])  # the second time it knows that the big one is full
        self.assertEqual(self.time.now, 1000)  # nobody had to wait
        self.time.now += 41
        self.assertEqual(self.ask(), "big")

    def test_waits_a_moment_when_all_are_full(self):
        self.answers = {"big": [full(9)], "small": [full(4)], "other": [full(30)]}
        self.assertEqual(self.ask(), "small")  # this one has room again first
        self.assertEqual(self.time.now, 1004)

    def test_says_so_when_it_takes_too_long(self):
        self.answers = {"big": [full(300)], "small": [full(50)], "other": [full(90)]}
        with self.assertRaises(AllFull) as problem:
            self.ask()
        self.assertEqual((problem.exception.seconds, self.time.now), (50, 1000))
        with self.assertRaises(AllFull):
            self.ask()
        self.assertEqual(len(self.asked), 3)  # the second time it doesn't even ask

    def test_no_patience(self):
        self.answers = {"big": [full(3)]}
        with self.assertRaises(AllFull):
            self.ask(["big"], patience=0)

    def test_a_model_that_groq_took_away(self):
        self.answers = {"big": [GONE]}
        self.assertEqual([self.ask(), self.ask()], ["small", "small"])
        self.assertEqual(self.asked, ["big", "small", "small"])

    def test_a_broken_model_and_a_broken_groq(self):
        self.answers = {"big": [httpx.Response(503)]}
        self.assertEqual(self.ask(), "small")
        ai_models.room_again.clear()
        self.answers = {model: [httpx.Response(500)] for model in MODELS}
        with self.assertRaises(httpx.HTTPStatusError):
            self.ask()

    def test_a_wrong_key_is_not_tried_three_times(self):
        self.answers = {"big": [httpx.Response(401)]}
        with self.assertRaises(httpx.HTTPStatusError):
            self.ask()
        self.assertEqual(self.asked, ["big"])

    def test_a_closed_connection_gets_a_second_try(self):
        self.answers = {"big": [httpx.RemoteProtocolError("closed")]}
        self.assertEqual(self.ask(), "big")

    def test_json(self):
        self.answers = {"big": [httpx.Response(200, json={"choices": [{"message": {"content": '{"tip": "Sleep."}'}}]})]}
        self.assertEqual(ask_json(MODELS, [], {}), {"tip": "Sleep."})

    def test_words_for_the_wait(self):
        self.assertEqual([say_wait(s) for s in (0.2, 11.2, 99, 101)], ["1 second", "12 seconds", "99 seconds", "2 minutes"])


if __name__ == "__main__":
    unittest.main()
