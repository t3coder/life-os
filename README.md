# Tracko

My study, gym, sports, food, sleep and fun, all in one place. I log things in plain forms, and the home page turns them into a few numbers I actually look at.

![The home page, a gym page and two dashboards](docs/screens.jpg)

*The numbers in this picture are made-up examples.*

## What it does

| Part | What you can do |
| --- | --- |
| Today | Pick your top 3 for the day, see what is due soon, and see how far you are from your targets |
| Study | Run a focus timer with a small floating window, count down to exams, and keep track of assignments |
| Gym | Log sets, reps and weight, and see what you lifted last time |
| Sports | Add your own sports and log the minutes (and goals, if the sport has them), with an estimate of the calories |
| Food | Log meals, compare protein and calories with your targets, and log a usual meal again with one tap |
| Sleep | See your last 7 nights as lines, and your average |
| Fun | Keep lists of movies and games, and get a pick that fits your free time |

There is also an AI on every page, called pAI. My surname is Pai, and it has AI in it. Type "I ate 100g rice" and it logs the meal, or ask what to do next. You can also tap the mic and say it. At the top of every page it can give one tip from your own numbers.

The gear at the top right opens Settings: dark or light, your targets, the timers, the voice, and your data. There you can export everything as one JSON file, import it again, or reset one part or everything.

Every part has a 3D object that you can turn in any direction. The Study page also shows job market news.

## Built with

- **Frontend:** React 19 and Vite, with plain CSS and WebGL
- **Backend:** Python with FastAPI and SQLAlchemy
- **Database:** PostgreSQL

```mermaid
flowchart LR
  B["Browser: React<br>localhost:5173"] -->|"fetch, JSON"| A["Backend: FastAPI<br>localhost:8001"]
  A -->|SQLAlchemy| D[(PostgreSQL)]
  A -->|"once in a while"| N[GNews]
  A -->|"pAI, food"| G[Groq]
  A -->|"calories"| U[USDA]
```

## How it works

- **One copy of every list.** `useLog.js` loads each list once and shares it with the whole app. Log a meal on the Food page, and the number on the home page changes too.
- **The backend does the sums that must be right.** It works out the hours slept, the minutes studied and the calories of a sport, so the page can't send a wrong number.
- **Removing a subject never changes the past.** Study sessions and assignments store the name of the subject as text.
- **The words are plain functions.** `summary.js` turns the lists into sentences like "49 g protein left". It needs no browser, so it has automatic tests.
- **The 3D objects are photos.** Blender made between 66 and 106 photos of each object, and for every photo a picture of how far away each pixel is. A small WebGL program bends the nearest photos to the exact angle and mixes them. They look like studio pictures and load fast. See `frontend/src/object3d`.
- **Only what you need, only when it changes.** A page first loads the last weeks of a list, and "Show more" gets the rest. The 3D objects are only drawn while they move. Settings, pAI and the dashboards are loaded when you open them.

## Run it on your own computer

You need Python 3.12 or newer, Node 22 or newer, and PostgreSQL. These commands are for Windows.

1. Make an empty database called `lifeos` in PostgreSQL.
2. Set up the backend:

   ```
   cd backend
   python -m venv venv
   venv\Scripts\activate
   pip install -r requirements.txt
   copy .env.example .env
   ```

   Open `.env` and fill in your database password. The tables are made the first time the backend starts.
3. Set up the frontend:

   ```
   cd frontend
   npm install
   ```
4. Double-click `start.bat`. It starts both and opens http://localhost:5173.

### Install it as an app

With Tracko open in Chrome, Edge or Brave, click the install icon at the right end of the address bar. It gets its own window and a place in the Start menu. The backend and frontend still have to run, so start it with `start.bat`.

To check the code, run `npm test` and `npm run lint` in the `frontend` folder, and `python -m unittest` in the `backend` folder with the venv on. The tests for export, import and reset make their own database, `lifeos_test`, and never open the real one.

## What comes next

- Login, and putting it online
- Installing it on a phone
- Paper Replay: what would I have scored in last year's paper with the topics I know now?

## Credits

- The game controller is [Game Controller, Version 1](https://sketchfab.com/3d-models/game-controller-version-1-370605dc38244553bc339afb5cab4e2c) by Reality_3D, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), relit and rendered.
- The body of the person is based on the [MakeHuman](http://www.makehumancommunity.org) model (CC0).
- The sports calories use effort numbers (MET) from the [2024 Adult Compendium of Physical Activities](https://pacompendium.com).
- Letters: Big Shoulders Display and Instrument Sans, from Google Fonts.
