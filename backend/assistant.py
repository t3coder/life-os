# The AI chat. It turns a message like "I ate 100g rice" into a saved meal and a short answer.
#
#   1. Python reads your data and writes a short summary, with every number already worked out
#   2. Groq (an AI) gets the summary and your message. It gives back a reply and a list of actions
#   3. Python checks each action, looks up the calories of meals, and saves what is right
#   4. Python says what was added, because only Python knows what was really saved

import json
import logging
import math
import os
import re
from collections import Counter
from datetime import datetime, timedelta

import httpx
from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import func
from sqlalchemy.exc import SQLAlchemyError

from food_lookup import FOOD_FIELDS, FOOD_RULES, GROQ_MODEL, GROQ_URL, LookupFailed, NotSure, add_up_foods
from models import (
    Assignment,
    DailyTask,
    FootballSession,
    FunItem,
    Meal,
    SleepLog,
    Sport,
    StudySession,
    Subject,
    Targets,
    Todo,
    Workout,
    WorkoutSet,
)
from sports import EFFORT_MET, add_sport, find_sport

GROQ_MODELS_URL = "https://api.groq.com/openai/v1/models"
MOST_ACTIONS = 20  # for one message

# What the tip of each page is about
TIP_TOPICS = {
    "today": "my day: my top 3, to-dos, targets and what is due",
    "study": "studying: my exams, assignments and study time",
    "gym": "the gym: what I trained this week",
    "sports": "sports: how much I played this week",
    "food": "food: my protein and calories of today",
    "sleep": "sleep: my last nights and my target",
    "fun": "free time: what to watch or play from my list, if my work allows it",
}

# These messages show up in the backend window. They never contain a key
log = logging.getLogger("uvicorn.error")


# Something went wrong, with a message that the page can show
class AssistantFailed(Exception):
    pass


# ---------- What Groq gets to read ----------

INSTRUCTIONS = f"""You are Pai, the assistant in Tracko, an app where one person logs their life. If they ask who you are, you are Pai. You get a summary of
their real data, the last few messages, and a new message.

Always answer with only this JSON, also when there is nothing to save:
{{"actions": [{{"type": "...", "data": {{...}}}}], "reply": "..."}}

"actions" are the things to save, only for the newest message:
- Add only what they say happened or ask you to add. A question or a hello adds nothing.
- If it answers your question, finish that action with everything they said before. "I ate paneer", "How many
  grams?", "50" is 50 grams of paneer. "yes" to "Did you mean 100 grams?" is 100 grams. "yes" to "Should I add
  it?" is the same action again. After "Which biryani was it?", name is the one they choose.
- What you said was "Added" is done. Never add it again.
- Can't be true for one person, like 100 pounds of paneer or 20 hours of sleep: don't add it. Ask with the likely
  amount: "Did you mean 100 grams?"
- A needed detail is missing: don't add that action. Ask for it in the reply.
- Dates are YYYY-MM-DD, times HH:MM (24 hours). Today, unless they say another day.
- meal: description is the food with the amount, "50g paneer". Never ask which meal it was. If they don't say, use
  the time: before 11:00 breakfast, before 16:00 lunch, before 19:00 snack, later dinner. Pieces ("2 idli"), a bowl,
  a plate or a dish is enough: the app knows the weight. Ask how many grams only if there is no amount at all for a
  food that people weigh, like paneer, rice or chicken.
- sleep: date is the day they woke up. Needs bed_time, wake_time and quality, 1 (bad) to 5 (great). Ask for
  all that are missing.
- gym_set: one action for EACH set, 3 sets are 3 actions. Needs reps, and weight_kg if the exercise uses weights (else
  null). Use the name from "Exercises" if it is the same one.
- sport: one session of a sport or game that moves the body. Needs minutes. type is only for football, else "other".
  Goals and assists are 0 if not said. effort (how hard the sport is) and has_goals (goals and assists count in it)
  are your guess, so never ask about them.
- assignment: school work. subject is from "Subjects" or null. due_date is null if not said.
- todo: something to do. task: only if they ask for it in their top 3 of today.
- fun: a movie or game for their list. Needs minutes: of the movie, or of one round of the game.
- subject: a new one for their list, like "CN", not one already in "Subjects". exam_date is null if not said.
- study: study time that is over, like "Study 2 hours of CN, log it". Needs subject and minutes.
- timer: starts the focus timer now, so never ask when. Needs subject. planned_minutes is null if not said. For a
  new subject they want too, also give the subject action.
- stop_timer: stops the running timer and saves the time. subject is null.
- For sport, study and timer, use the name from "Sports" or "Subjects" if it is the same one, else the name they
  said. Give the action also for an unknown name, and don't ask about it: the app does.
- You can't change or delete anything. Say they can do that on the page itself, or with Undo.
- For anything not in this list, say plainly that you can't do that yet.

Foods in a meal:
{FOOD_RULES}

"reply":
- Talk like a friend: short and plain, 1 to 3 sentences. No lists, markdown or emoji.
- Always answer. "Hi" gets a hello. "How is my day going?" gets the 2 or 3 most important things from the summary.
- Never say that something is added, logged or saved: the app does. So with actions it can be empty (""). If they
  didn't ask to add something, don't talk about adding or logging.
- Every number about them must be in the summary. Don't calculate, and never give calories or protein of a food.
- "What should I do now?": pick one thing from the summary that fits the time (at night that can be sleep),
  and say why."""

# Groq gets this just before a message that you said with the mic
VOICE_NOTE = """The next message was spoken and written down by a computer, so words can be wrong, often one that
sounds the same or another unit. Take what they most likely said. If an amount or word is unlikely, don't add it.
Only ask, for example "Did you mean 100 grams?" and nothing more."""


def make_object(fields):
    return {
        "type": "object",
        "properties": fields,
        "required": list(fields),
        "additionalProperties": False,
    }


TEXT = {"type": "string"}
NUMBER = {"type": "integer"}
MAYBE_TEXT = {"type": ["string", "null"]}
MAYBE_DECIMAL = {"type": ["number", "null"]}
MAYBE_NUMBER = {"type": ["integer", "null"]}

# What each action must contain. The names are the same as in the schemas in main.py.
# A meal has no calories here, so the AI can't make them up
ACTION_FIELDS = {
    "meal": {
        "date": TEXT,
        "meal_type": {"type": "string", "enum": ["breakfast", "lunch", "dinner", "snack"]},
        "description": TEXT,
        "foods": {"type": "array", "items": make_object(FOOD_FIELDS)},
    },
    "sleep": {"date": TEXT, "bed_time": TEXT, "wake_time": TEXT, "quality": NUMBER, "notes": MAYBE_TEXT},
    "gym_set": {"workout_date": TEXT, "exercise": TEXT, "reps": NUMBER, "weight_kg": MAYBE_DECIMAL},
    "sport": {
        "date": TEXT,
        "sport": TEXT,
        "effort": {"type": "string", "enum": ["light", "medium", "hard"]},
        "has_goals": {"type": "boolean"},
        "type": {"type": "string", "enum": ["training", "match", "other"]},
        "minutes": NUMBER,
        "goals": NUMBER,
        "assists": NUMBER,
        "notes": MAYBE_TEXT,
    },
    "assignment": {"title": TEXT, "subject": MAYBE_TEXT, "due_date": MAYBE_TEXT},
    "todo": {"text": TEXT, "date": TEXT},
    "task": {"title": TEXT, "date": TEXT},
    "fun": {"title": TEXT, "kind": {"type": "string", "enum": ["movie", "game"]}, "minutes": NUMBER, "mood": MAYBE_TEXT},
    "subject": {"name": TEXT, "exam_date": MAYBE_TEXT},
    "study": {"date": TEXT, "subject": TEXT, "topic": MAYBE_TEXT, "minutes": NUMBER},
    "timer": {"subject": TEXT, "topic": MAYBE_TEXT, "planned_minutes": MAYBE_NUMBER},
    "stop_timer": {"subject": MAYBE_TEXT},
}

# Tells Groq exactly what the answer must look like, so we can always read it
ANSWER_SHAPE = make_object({
    "actions": {
        "type": "array",
        "items": {
            "anyOf": [
                make_object({"type": {"type": "string", "enum": [name]}, "data": make_object(fields)})
                for name, fields in ACTION_FIELDS.items()
            ]
        },
    },
    "reply": TEXT,
})


# ---------- Step 1: the summary of your data ----------

# 95 to "1h 35m"
def say_minutes(minutes):
    hours, rest = divmod(round(minutes), 60)
    if hours == 0:
        return f"{rest}m"
    return f"{hours}h {rest}m" if rest else f"{hours}h"


# "today", "tomorrow", "in 3 days", "2 days ago"
def say_day(day, today):
    days = (day - today).days
    names = {0: "today", 1: "tomorrow", -1: "yesterday"}
    if days in names:
        return names[days]
    return f"in {days} days" if days > 0 else f"{-days} days ago"


# "800 cal of 2400 cal, 1600 cal left", or only "800 cal" without a target
def say_total(value, target, unit):
    if not target:
        return f"{value:g} {unit} (no target)"
    left = round(target - value, 1)
    return f"{value:g} {unit} of {target:g} {unit}, " + (f"{left:g} {unit} left" if left > 0 else "target reached")


# Everything the AI needs to know, in a few lines. All the sums are done here
def make_summary(db, now):
    today = now.date()
    week = [today - timedelta(days=n) for n in range(7)]  # today first
    since = week[-1]

    meals = db.query(Meal).filter(Meal.date >= since).all()
    nights = db.query(SleepLog).filter(SleepLog.date >= since).all()
    workouts = db.query(Workout).filter(Workout.date >= since).all()
    sets = db.query(WorkoutSet).filter(WorkoutSet.workout_date >= since).all()
    played = db.query(FootballSession).filter(FootballSession.date >= since).all()
    # One day extra, because these times can be saved in another time zone
    midnight = datetime.combine(since - timedelta(days=1), datetime.min.time()).astimezone()
    sessions = db.query(StudySession).filter(StudySession.started_at >= midnight).all()
    targets = db.get(Targets, 1) or Targets()

    def total(items, field, day):
        return sum(getattr(item, field) or 0 for item in items if item.date == day)

    def studied(day):
        return sum(s.actual_minutes or 0 for s in sessions if s.ended_at and s.started_at.astimezone().date() == day)

    def slept(day):
        return next((night.hours * 60 for night in nights if night.date == day), None)

    def sets_done(day):
        return total(workouts, "sets", day) + sum(1 for s in sets if s.workout_date == day)

    def say_sleep(day):
        return "sleep not logged" if slept(day) is None else f"slept {say_minutes(slept(day))}"

    lines = [
        f"Now: {now:%A} {today.isoformat()}, {now:%H:%M}",
        f"Calories today: {say_total(total(meals, 'calories', today), targets.calories, 'cal')}",
        f"Protein today: {say_total(round(total(meals, 'protein_g', today), 1), targets.protein_g, 'g')}",
        f"Studied today: {say_total(studied(today), targets.study_minutes, 'minutes')}",
        f"Last night: {say_sleep(today)}" + (f", target {targets.sleep_hours:g} hours" if targets.sleep_hours else ""),
        f"Gym today: {sets_done(today)} sets. Sports today: {total(played, 'minutes', today)} minutes",
    ]
    running = next((s for s in sessions if s.ended_at is None), None)
    if running:
        lines.append(f"The focus timer is running now, for {running.subject}")

    # The lists. Only the first few of each, so the message to Groq stays small
    def add_list(name, items):
        lines.append(f"{name}: " + ("; ".join(items) if items else "none"))

    tasks = db.query(DailyTask).filter(DailyTask.date == today).order_by(DailyTask.id).all()
    add_list("Top 3 of today", [f"{task.title} ({'done' if task.done else 'not done'})" for task in tasks])

    todos = db.query(Todo).filter(Todo.date <= today, Todo.done.is_(False)).order_by(Todo.date).limit(10)
    add_list("To-dos not done", [todo.text for todo in todos])

    # is_not(True) also finds the old rows where "done" is empty
    open_assignments = db.query(Assignment).filter(Assignment.done.is_not(True))
    due = open_assignments.order_by(Assignment.due_date.nulls_last(), Assignment.id).limit(10)
    add_list("Assignments not done", [
        f"{a.title} ({a.subject or 'no subject'}, "
        + (f"due {say_day(a.due_date, today)}, {a.due_date}" if a.due_date else "no due date") + ")"
        for a in due
    ])

    subjects = db.query(Subject).order_by(Subject.exam_date.nulls_last(), Subject.name).all()
    add_list("Subjects", [
        s.name + (f" (exam {say_day(s.exam_date, today)})" if s.exam_date and s.exam_date >= today else "")
        for s in subjects
    ])

    waiting = db.query(FunItem).filter(FunItem.status != "done").order_by(FunItem.id).limit(8)
    add_list("Movies and games to go", [f"{item.title} ({item.kind}, {say_minutes(item.minutes)})" for item in waiting])

    names = [name for (name,) in db.query(WorkoutSet.exercise).union(db.query(Workout.exercise)).limit(30)]
    add_list("Exercises", names)
    add_list("Sports", [sport.name for sport in db.query(Sport).order_by(Sport.id)])

    # Today is already above, and what didn't happen is left out
    lines.append("The 6 days before (no gym, sports or study if it isn't there):")
    for day in week[1:]:
        done = [
            studied(day) and f"studied {say_minutes(studied(day))}",
            sets_done(day) and f"{sets_done(day)} gym sets",
            total(played, "minutes", day) and f"sports {say_minutes(total(played, 'minutes', day))}",
            f"{total(meals, 'calories', day)} cal",
            f"{total(meals, 'protein_g', day):g} g protein",
            say_sleep(day),
        ]
        lines.append(f"- {day:%a} {day}: " + ", ".join(part for part in done if part))
    return "\n".join(lines)


# ---------- Step 2: one question to Groq ----------

def ask_groq(messages):
    key = os.getenv("GROQ_API_KEY")
    if not key:
        raise AssistantFailed("GROQ_API_KEY is missing. Add it to backend/.env and restart the backend")

    try:
        with httpx.Client(timeout=30) as client:
            response = client.post(
                GROQ_URL,
                headers={"Authorization": f"Bearer {key}"},
                json={
                    "model": GROQ_MODEL,
                    "temperature": 0,
                    "reasoning_effort": "low",
                    "max_completion_tokens": 2500,
                    "messages": messages,
                    "response_format": {
                        "type": "json_schema",
                        "json_schema": {"name": "answer", "strict": True, "schema": ANSWER_SHAPE},
                    },
                },
            )
        response.raise_for_status()
        answer = json.loads(response.json()["choices"][0]["message"]["content"])
        return str(answer["reply"]), list(answer["actions"])
    except httpx.HTTPStatusError as error:
        status = error.response.status_code
        log.warning("Assistant: Groq answered with error %s", status)
        if status == 429:
            wait = say_wait(error.response.headers.get("retry-after"))
            raise AssistantFailed(f"AI is busy, try again in {wait}")
        plain_text = find_plain_text(error.response)
        if plain_text:
            return plain_text, []
        if status == 400:
            raise AssistantFailed("AI gave a strange answer. Try again, or say it in another way")
        if status >= 500:
            raise AssistantFailed("AI isn't working right now. Try again in a minute")
        raise AssistantFailed(f"Groq said no (error {status}). Check GROQ_API_KEY")
    except httpx.HTTPError as error:
        log.warning("Assistant: could not reach Groq (%s)", type(error).__name__)
        raise AssistantFailed("Could not reach the AI. Check your internet")
    except (KeyError, IndexError, TypeError, ValueError):
        log.warning("Assistant: could not read the answer from Groq")
        raise AssistantFailed("AI gave a strange answer. Try again, or say it in another way")


# Does Groq accept our key? This only asks for the list of models, so it costs nothing of the free limit
def is_groq_connected():
    key = os.getenv("GROQ_API_KEY")
    if not key:
        return False
    try:
        with httpx.Client(timeout=6) as client:
            return client.get(GROQ_MODELS_URL, headers={"Authorization": f"Bearer {key}"}).status_code == 200
    except (httpx.HTTPError, ValueError):  # no internet, or a key with strange letters
        return False


# Sometimes the AI forgets the JSON and only writes a sentence. Groq calls that an error (400), but
# sends the sentence along. It has no actions in it, so it can be used as a normal reply
def find_plain_text(response):
    try:
        written = response.json()["error"]["failed_generation"].strip()
    except (KeyError, TypeError, ValueError, AttributeError):
        return None
    return None if "{" in written else written


# Groq says how many seconds to wait. If it doesn't, 20 is a good guess
def say_wait(seconds):
    try:
        seconds = max(1, math.ceil(float(seconds)))
    except (TypeError, ValueError):
        seconds = 20
    if seconds < 100:
        return f"{seconds} seconds"
    return f"{math.ceil(seconds / 60)} minutes"


# ---------- Step 3: check and save the actions ----------

# What to call each action when it could not be saved
NAMES = {
    "meal": "meal",
    "sleep": "sleep",
    "gym_set": "gym set",
    "sport": "sport session",
    "assignment": "assignment",
    "todo": "to-do",
    "task": "top 3 task",
    "fun": "movie or game",
    "subject": "subject",
    "study": "study time",
    "timer": "timer",
    "stop_timer": "timer",
}

# What the app did with it, for a message like "I didn't start the timer: ..."
VERBS = {"timer": "start", "stop_timer": "stop"}


# An action that can't be saved, with the reason
class BadAction(Exception):
    pass


# An action that is only saved after you answer this question
class AskFirst(Exception):
    pass


# More of one food than this is unlikely, so ask first. More than MOST_GRAMS is never saved
MANY_GRAMS = 1500
MOST_GRAMS = 5000

HEAVY = re.compile(r"(\d+(?:\.\d+)?)\s*(?:pounds?|lbs?|kgs?|kilos?|kilograms?)\b", re.IGNORECASE)


# "100 pounds of paneer" to "Did you mean 100 grams of paneer?"
def ask_amount(food, message):
    amounts = HEAVY.findall(message)
    if len(amounts) == 1 and float(amounts[0]) >= 20:
        return f"Did you mean {amounts[0]} grams of {food['name']}?"
    return f"That is a lot of {food['name']}. How many grams did you have?"


# "Which biryani was it: Veg biryani, Chicken biryani or Egg biryani?"
def ask_which_food(problem):
    *others, last = problem.choices
    if not others:
        return f"Did you mean {last}?"
    return f"Which {problem.name} was it: {', '.join(others)} or {last}?"


# The same times as on the Food page
def guess_meal(now):
    if now.hour < 11:
        return "breakfast"
    if now.hour < 16:
        return "lunch"
    if now.hour < 19:
        return "snack"
    return "dinner"


# Words that say when you ate, without the name of the meal
WHEN = re.compile(
    r"\b(brunch|supper|morning|noon|afternoon|evening|tonight|night|yesterday)\b|\d\s*(am|pm)\b|\bat \d", re.IGNORECASE
)


# The meal comes from the clock, unless you said which one it was, or when it was
def pick_meal(chosen, said, now):
    if str(chosen) in said.lower() or WHEN.search(said):
        return chosen
    return guess_meal(now)


# Your message, with the earlier ones that it belongs to: "I ate paneer", (How many grams?), "50".
# An answer without a question mark means that the part before it is finished
def get_said(message, history):
    said = [message]
    for old in reversed(history):
        if old["role"] == "user":
            said.append(old["text"])
        elif "?" not in old["text"]:
            break
    return " ".join(reversed(said))


# The words on the small chip under the reply, and in "Added ...". data is what was asked for
def make_label(name, saved, data, today):
    if name == "meal":
        label = f"{saved.description}, {saved.calories} cal, {saved.protein_g:g} g protein"
    elif name == "sleep":
        label = f"Sleep, {say_minutes(saved.hours * 60)}"
    elif name == "gym_set":
        weight = f" x {saved.weight_kg:g}kg" if saved.weight_kg is not None else " reps"
        label = f"{saved.exercise}, {saved.reps}{weight}"
    elif name == "sport":
        kind = f" {saved.type}" if saved.type != "other" else ""  # "Football match", but only "Badminton"
        label = f"{saved.sport}{kind}, {say_minutes(saved.minutes)}"
    elif name == "assignment":
        return f"Assignment: {saved.title}" + (f", due {say_day(saved.due_date, today)}" if saved.due_date else "")
    elif name == "todo":
        label = f"To-do: {saved.text}"
    elif name == "task":
        label = f"Top 3: {saved.title}"
    elif name == "study":
        label = f"Studied {saved.subject}, {say_minutes(saved.actual_minutes)}"
        return label if data.date == today else f"{label} ({say_day(data.date, today)})"
    elif name == "timer":
        return f"Focus timer, {saved.subject}" + (f", {say_minutes(saved.planned_minutes)}" if saved.planned_minutes else "")
    elif name == "subject":
        return f"Subject: {saved.name}" + (f", exam {say_day(saved.exam_date, today)}" if saved.exam_date else "")
    else:
        return f"{saved.kind.capitalize()}: {saved.title}"

    day = saved.workout_date if name == "gym_set" else saved.date
    return label if day == today else f"{label} ({say_day(day, today)})"


# "minutes is missing", from the long explanation that Pydantic gives
def explain(error):
    first = error.errors()[0]
    field = str(first["loc"][0]).replace("_", " ") if first["loc"] else "something"
    if first["type"] == "missing" or first["input"] is None:
        return f"{field} is missing"
    return f"{field} isn't right"


# Things that fit the schema, but still can't be true
def check_sense(name, data, today):
    for field in ("title", "text", "exercise", "description", "name", "subject"):
        if name == "assignment" and field == "subject":
            continue  # that one can be empty
        if field in type(data).model_fields and not getattr(data, field).strip():
            raise BadAction(f"{field} is missing")
    if name in ("meal", "sleep", "sport", "gym_set", "study"):
        if (data.workout_date if name == "gym_set" else data.date) > today:
            raise BadAction("that day is still to come")
    if name == "timer" and data.planned_minutes is not None and not 1 <= data.planned_minutes <= 600:
        raise BadAction("it can be 1 minute to 10 hours")
    if name == "sport" and (not 1 <= data.minutes <= 600 or data.goals < 0 or data.assists < 0):
        raise BadAction("the numbers aren't right")


# The question before a new sport goes in your list
def ask_sport(sport, effort, has_goals):
    goals = "with" if has_goals else "without"
    return f"{sport} isn't in your sports yet. Should I add it, with {effort} effort and {goals} goals?"


# Finds the subject of a study action in your list. A new one is only added after you said yes.
# Gives back its name if it was added now
def allow_subject(data, db, add, history, message):
    name = data.subject.strip()[:40]
    known = db.query(Subject).filter(func.lower(Subject.name) == name.lower()).first()
    if known:
        data.subject = known.name  # "cn" becomes "CN"
        return None
    asked = history[-1]["text"].lower() if history and history[-1]["role"] == "assistant" else ""
    if not (name.lower() in asked and "add" in asked and "?" in asked):
        raise AskFirst(f"{name} isn't in your subjects yet. Should I add it?")
    if NO.search(message):
        raise BadAction(f"{name} isn't in your subjects")
    schema, save = add
    data.subject = save(schema(name=name), db).name
    return data.subject


NO = re.compile(r"^\W*(no|nope|nah|don['’]?t|never|cancel|stop)\b", re.IGNORECASE)


# Adds the sport of a session to your list, but only if the last thing the chat asked was that question
def allow_sport(data, effort, has_goals, db, history, message):
    sport = data.sport.strip()
    if not sport or find_sport(sport, db):
        return None  # an empty name is refused when the session is saved
    sport = sport[:1].upper() + sport[1:24]
    asked = history[-1]["text"].lower() if history and history[-1]["role"] == "assistant" else ""
    if not (sport.lower() in asked and "add" in asked and "?" in asked):
        raise AskFirst(ask_sport(sport, effort, has_goals))
    if NO.search(message):
        raise BadAction(f"{sport} isn't in your sports")
    data.sport = sport
    return add_sport(sport, effort, has_goals, db).name


# Saves one action. "allowed" is ASSISTANT_ACTIONS from main.py, and "said" is what get_said gives back.
# is_answer is true if you were answering a question
def save_action(action, db, allowed, now, said, is_answer, history, message):
    today = now.date()
    name, data = action["type"], dict(action["data"])
    schema, save = allowed[name]
    foods = data.pop("foods", []) if name == "meal" else []
    new_sport = new_subject = None  # the name, if this action also puts a sport or a subject in your list
    if name == "meal":
        # Numbers from the AI are thrown away. The real ones come from food_lookup.py
        data["calories"] = data["protein_g"] = None
        data["meal_type"] = pick_meal(data.get("meal_type"), said, now)

    try:
        checked = schema(**data)
        check_sense(name, checked, today)
        if name == "meal":
            for food in foods:
                if food["grams"] <= 0:
                    raise BadAction("the amount isn't right")
                if food["grams"] > MOST_GRAMS or (food["grams"] > MANY_GRAMS and not is_answer):
                    raise AskFirst(ask_amount(food, said))
            numbers = add_up_foods(foods[:10], db, message if is_answer else None)
            checked.calories, checked.protein_g = numbers["calories"], numbers["protein_g"]
        if name == "sport":
            effort = data.get("effort") if data.get("effort") in EFFORT_MET else "medium"
            new_sport = allow_sport(checked, effort, data.get("has_goals") is True, db, history, message)
        if name in ("study", "timer"):
            new_subject = allow_subject(checked, db, allowed["subject"], history, message)
        saved = save(checked, db)
    except ValidationError as error:
        raise BadAction(explain(error))
    except NotSure as problem:
        raise AskFirst(ask_which_food(problem))
    except LookupFailed as problem:
        raise BadAction(f"{problem}. You can log it on the Food page")
    except HTTPException as problem:  # for example "You already have 3 for this day"
        raise BadAction(problem.detail)
    except SQLAlchemyError:
        db.rollback()
        raise BadAction("the database could not save it")
    return {
        "type": name, "id": saved.id, "label": make_label(name, saved, checked, today),
        "new_sport": new_sport, "new_subject": new_subject,
    }


def stop_timer(stop, db):
    try:
        return stop(db)
    except HTTPException as problem:  # it wasn't running
        raise BadAction(problem.detail)
    except SQLAlchemyError:
        db.rollback()
        raise BadAction("the database could not save it")


# ---------- Step 4: the reply ----------

DID = r"(added|logged|saved|recorded|tracked|noted|created|started|stopped)"
CLAIM = re.compile(
    rf"\bI(['’]ve| have)?( just| also| now)* {DID}\b|\bI(['’]ll| will)( just| also| now)* (add|log|save|record|note|create|start|stop)\b"
    rf"|^{DID}\b|\b(is|are|was|were|been|it['’]s) (now |already )?{DID}\b",
    re.IGNORECASE,
)
NOT_A_CLAIM = re.compile(r"\b(not|no|nothing|never|yet|if|once|when|after|before)\b|n['’]t\b|\?$", re.IGNORECASE)

# A number with a unit that is about your data, like "130 cal" or "2.7 g". Both must be on the same line:
# in the summary the time "22:18" stands above "Calories today", and that isn't 18 calories
MEASURED = re.compile(r"(\d[\d,]*(?:\.\d+)?)[^\S\n]*(?:kcal|cal|calories|g|grams|kg)\b", re.IGNORECASE)


# A question about an amount, like "Did you mean 100 grams?". It asks for a number, so it doesn't make one up
ASKS_AMOUNT = re.compile(r"\b(did you mean|how many|how much)\b.*\?$", re.IGNORECASE)
NUTRITION = re.compile(r"\bk?cal|protein", re.IGNORECASE)


def get_measured(text):
    return {float(number.replace(",", "")) for number in MEASURED.findall(text)}


# The AI is told not to say these two things. This makes sure of it, by leaving those sentences out:
#   - that something was saved
#   - a calorie, gram or kilo number that it did not get from us
def clean_reply(reply, known_text):
    known = get_measured(known_text)
    good = []
    for sentence in re.split(r"(?<=[.!?])\s+|\n+", reply.strip()):
        if CLAIM.search(sentence) and not NOT_A_CLAIM.search(sentence):
            continue
        is_question = ASKS_AMOUNT.search(sentence) and not NUTRITION.search(sentence)
        if not is_question and not get_measured(sentence) <= known:
            continue
        good.append(sentence)
    return " ".join(good).strip()


# "Added Push-up, 10 reps (3 times)." The timer isn't added but started
def say_added(added):
    counts = Counter(item["label"] for item in added if item["type"] != "timer")
    parts = [f"{item['new_sport']} is in your sports now." for item in added if item["new_sport"]]
    parts += [f"{item['new_subject']} is in your subjects now." for item in added if item["new_subject"]]
    if counts:
        labels = "; ".join(label + (f" ({n} times)" if n > 1 else "") for label, n in counts.items())
        parts.append(f"Added {labels}.")
    parts += [f"Started the {item['label'][0].lower()}{item['label'][1:]}." for item in added if item["type"] == "timer"]
    return " ".join(parts)


# The tip at the top of a page. The AI only reads here, so nothing can be saved
def give_tip(part, db):
    summary = make_summary(db, datetime.now())
    message = (
        f"Give me one tip for right now, only about {TIP_TOPICS[part]}. One or two short sentences, at most 30 words. "
        "Say what to do next and why, from my own data. Only use numbers that are in the summary, and never say how many grams to eat. "
        "If there is almost no data about it, say what to log first. No greeting, no question and no actions."
    )
    reply, _ = ask_groq([
        {"role": "system", "content": INSTRUCTIONS},
        {"role": "system", "content": f"Summary of their data:\n{summary}"},
        {"role": "user", "content": message},
    ])
    tip = clean_reply(reply, summary)
    if not tip:
        raise AssistantFailed("No good tip this time. Try again")
    return tip


# A new subject comes before the timer that needs it, and an old timer stops before a new one starts
def get_turn(action):
    name = action.get("type") if isinstance(action, dict) else None
    return {"subject": 0, "stop_timer": 1}.get(name, 2)


# All the steps together. history is a list of { role, text }, the oldest first.
# is_voice is true if you said the message with the mic
def answer_message(message, history, db, allowed, is_voice=False):
    now = datetime.now()
    said = get_said(message, history)
    is_answer = bool(history) and history[-1]["role"] == "assistant" and "?" in history[-1]["text"]
    summary = make_summary(db, now)
    reply, actions = ask_groq([
        {"role": "system", "content": INSTRUCTIONS},
        {"role": "system", "content": f"Summary of their data:\n{summary}"},
        *[{"role": old["role"], "content": old["text"]} for old in history],
        *([{"role": "system", "content": VOICE_NOTE}] if is_voice else []),
        {"role": "user", "content": message},
    ])

    added, problems, questions, stopped = [], [], [], []
    for action in sorted(actions[:MOST_ACTIONS], key=get_turn):
        try:
            name = action["type"] if action["type"] in allowed else None
            if name is None:
                raise BadAction("I can't do that")
            if name == "stop_timer":
                session = stop_timer(allowed[name][1], db)
                stopped.append(f"Stopped the focus timer. You studied {session.subject} for {say_minutes(session.actual_minutes)}.")
                continue
            added.append(save_action(action, db, allowed, now, said, is_answer, history, message))
        except AskFirst as question:
            questions.append(str(question))
        except BadAction as problem:
            verb = VERBS.get(name, "add")
            problems.append(f"I didn't {verb} the {NAMES[name]}: {problem}." if name else f"I skipped something: {problem}.")
        except (KeyError, TypeError, ValueError):  # the action isn't even in the right shape
            problems.append("I skipped something, because it wasn't clear.")
    if len(actions) > MOST_ACTIONS:
        problems.append(f"I can only add {MOST_ACTIONS} things at a time, so I left out the rest.")

    known_text = " ".join([summary, message, *[old["text"] for old in history]])
    parts = stopped + ([say_added(added)] if added else [])
    parts += dict.fromkeys(problems)  # the same problem only once
    # A question from Python is enough. The AI didn't know about it, so its own words may not fit
    parts += dict.fromkeys(questions) or [clean_reply(reply, known_text)]
    text = " ".join(part for part in parts if part)
    if not text and CLAIM.search(reply):  # the AI said that it saved something, but it didn't
        text = "I didn't add anything. Can you say it in another way?"
    answer = {"reply": text or "Sorry, I don't have an answer to that. Can you ask it in another way?", "added": added}
    return {**answer, "changed": ["timer"]} if stopped else answer
