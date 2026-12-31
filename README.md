# <img src="frontend/public/favicon.svg" alt="" height="26"> Tracko

My study, gym, sports, food, sleep and fun, all in one place. I log things in plain forms, and the home page turns them into a few numbers I actually look at.

![The login page, the home page with both characters, a gym page and two dashboards](docs/screens.jpg)

*The numbers in this picture are made-up examples.*

## What it does

| Part | What you can do |
| --- | --- |
| Today | Pick your top 3 for the day, see what is due soon, and see how far you are from your targets |
| Study | Run a focus timer with a small floating window, count down to exams, and keep track of assignments |
| Gym | Log sets, reps and weight, and see what you lifted last time |
| Sports | Add your own sports, each with its own symbol, and log the minutes (and goals, if the sport has them), with an estimate of the calories |
| Food | Log meals, compare protein and calories with your targets, and log a usual meal again with one tap |
| Sleep | See your last 7 nights as lines, and your average |
| Fun | Keep lists of movies and games, and get a pick that fits your free time |

There is also an AI on every page, called pAI. My surname is Pai, and it has AI in it. Type "I ate 100g rice" and it logs the meal, or ask what to do next. You can also tap the mic and say it. At the top of every page it can give one tip from your own numbers.

The gear at the top right opens Settings: dark or light, your targets, the timers, the voice, and your data. There you can export everything as one JSON file, import it again, or reset one part or everything.

Every part has a 3D object that you can turn in any direction. Sports shows the one of your sport, like a cricket bat or a shuttlecock. On the home page stands a man or a woman, and you choose which one. On the login page they move: he keeps a football in the air, and she lifts dumbbells. You can grab his ball and throw it. The Study page also shows job market news.

You need an account to log in, or you can try the demo. Every visitor gets a demo of their own, with made-up data.

## Safe

Tracko knows a lot about your day, so I spent a lot of time on keeping other people out. A two-step login, a fingerprint login and an app lock are there if you want them, and off if you don't. [SECURITY.md](SECURITY.md) says what stops which attack, what I found and fixed, and what is still open.

## Built with

- **Frontend:** React 19 and Vite, with plain CSS and WebGL
- **Backend:** Python with FastAPI and SQLAlchemy
- **Database:** PostgreSQL

```mermaid
flowchart LR
  B["Browser: React"] -->|"/api, JSON"| W["Website<br>Vite at home, Vercel online"]
  W -->|"sends /api on"| A["Backend: FastAPI"]
  A -->|"SQLAlchemy, Row Level Security"| D[(PostgreSQL)]
  A -->|"once in a while"| N[GNews]
  A -->|"pAI, food"| G[Groq]
  A -->|"calories"| U[USDA]
```

## How it works

- **One copy of every list.** `useLog.js` loads each list once and shares it with the whole app. Log a meal on the Food page, and the number on the home page changes too.
- **The backend does the sums that must be right.** It works out the hours slept, the minutes studied and the calories of a sport, so the page can't send a wrong number.
- **Everyone only sees their own things.** Every table with personal data has a user, and `accounts.py` adds "only the rows of this user" to every read and every save. So a route can't forget it. PostgreSQL checks the same thing once more with Row Level Security. The tests log in as two people and try to read, change and delete each other's data.
- **The page can't read its own login.** The key is in a cookie that only the browser can use. For that the page and the backend must be one website, so everything goes through `/api`: Vite sends it on at home, and Vercel does it online.
- **Removing a subject never changes the past.** Study sessions and assignments store the name of the subject as text.
- **The words are plain functions.** `summary.js` turns the lists into sentences like "49 g protein left". It needs no browser, so it has automatic tests.
- **The 3D objects are photos.** Blender made between 66 and 106 photos of each object, and for every photo a picture of how far away each pixel is. A small WebGL program bends the nearest photos to the exact angle and mixes them. They look like studio pictures and load fast. See `frontend/src/object3d`.
- **The two people on the login page are flip books.** Blender made a picture of every moment of a kick and of a lift. The football isn't in those pictures. It is drawn on top and follows real physics: each kick works out the exact speed that brings the ball to the next foot in time. See `frontend/src/moving`.
- **If one AI model is full, the next one answers.** Groq is free, but every model has a limit for each minute and each day. `ai_models.py` knows three models, remembers which one is full, and picks the first one with room.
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
4. Double-click `start.bat`. It starts both and opens http://localhost:5173. Make an account there. After an update it also installs new packages by itself.

There is no email at home, so what would be in an email shows up in the black backend window, like the link of "Forgot password?".

### Install it as an app

With Tracko open in Chrome, Edge or Brave, click the install icon at the right end of the address bar. It gets its own window and a place in the Start menu. The backend and frontend still have to run, so start it with `start.bat`.

To check the code, run `npm test` and `npm run lint` in the `frontend` folder, and `python -m unittest` in the `backend` folder with the venv on. The tests that need PostgreSQL make their own database, `lifeos_test`, and never open the real one. GitHub runs all of this after every push.

## Put it online

All of this is free. The database is at Neon, the backend at Render and the website at Vercel.

1. **Neon:** make a project in Singapore, and copy the connection string.
2. **Render:** New, Blueprint, and pick this repository. It reads `render.yaml` and asks for the secret values. Leave `FRONTEND_URL` for step 4: type `https://example.com` for now. Copy `ORIGIN_SECRET` from the Environment page of the service.
3. **Vercel:** import this repository, with `frontend` as the root directory. Add two environment variables: `BACKEND_URL` (the address Render gave you, without a / at the end) and `ORIGIN_SECRET`. Then deploy.
4. **Render again:** set `FRONTEND_URL` to the address Vercel gave you.
5. Open the website and make your account. Want your things from home there too? Export them at home in Settings, and import that file online.

Before you share it, go through the list in [SECURITY.md](SECURITY.md#before-it-goes-online). The free backend sleeps when nobody uses it, so the first page of the day takes about a minute.

## What comes next

- Installing it on a phone
- Paper Replay: what would I have scored in last year's paper with the topics I know now?

## Credits

- The game controller is [Game Controller, Version 1](https://sketchfab.com/3d-models/game-controller-version-1-370605dc38244553bc339afb5cab4e2c) by Reality_3D, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), relit and rendered.
- The bodies of the man and the woman are based on the [MakeHuman](http://www.makehumancommunity.org) model (CC0).
- The sports calories use effort numbers (MET) from the [2024 Adult Compendium of Physical Activities](https://pacompendium.com).
- Letters: Big Shoulders Display and Instrument Sans, from Google Fonts.
