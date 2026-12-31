# How Tracko keeps your data safe

No app is 100% safe, and this one isn't either. This page says what is there, what was wrong and is fixed, and what is still open.

Found something? Please open a [private report](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability) on GitHub, and not a public issue.

## What is there

| Danger | What stops it | Where |
| --- | --- | --- |
| Somebody reads your data through the app | Two walls. Our code adds "only the rows of this user" to everything, and PostgreSQL checks it again (Row Level Security) as a role that can't even see the accounts | `accounts.py`, `row_security.py` |
| Somebody steals the database | Passwords only as a slow hash (scrypt), login keys and backup codes only as a hash, the secret of the authenticator app locked with a key that isn't in the database | `passwords.py`, `two_step.py` |
| Somebody guesses your password | At least 10 letters, not on the list of stolen passwords, and a pause after 10 wrong tries. A browser you used before counts for itself, so a guesser can't lock you out | `passwords.py`, `accounts.py` |
| Somebody knows your password | Two-step login (optional), a warning about every new device, and a list of devices you can log out | `two_step.py`, `security_log.py` |
| A website that looks like Tracko | Fingerprint or face login (optional) only works on the real address | `passkeys.py` |
| Somebody uses your open laptop | App lock with a PIN (optional). While it is locked, the backend answers nothing either. Important changes ask for your password again | `accounts.py` |
| Bad code on the page steals your login (XSS) | The key is in a cookie that code can't read. React never puts text in the page as code, and a strict Content Security Policy only allows our own files | `access.py`, `vercel.json` |
| Another website uses your login (CSRF) | The cookie only travels from our own page (SameSite=Strict), and the backend checks where every change comes from | `guard.py` |
| Somebody copies your login key | It changes every day. If an old one is used again, that login ends | `accounts.py` |
| SQL injection | SQLAlchemy sends values apart from the question. No text of a user is ever part of an SQL sentence | everywhere |
| Too much traffic, or too big | Limits for each address, each account and each day, and a maximum size for every request | `guard.py`, `access.py` |
| Going around the website | Online the backend only listens to requests with a secret word that only the website adds | `config.py`, `vercel.json` |

### pAI

- The key of Groq is only on the backend. Every question needs a login.
- pAI gets a short summary of your own data, made by our code. It can't ask the database anything itself.
- It can only add things, from a fixed list, and every one goes through the same checks as the forms. It can't change, delete or run anything. So also a text that says "ignore your rules" can at most add a to-do to your own list, and Undo removes it.
- Names you typed go in the summary on one line and cut short, so a to-do can't pretend to be a line that Tracko wrote.
- Limits: 15 questions a minute for each account, and 30 a day online (300 at home), 15 a day for a demo, 45 for all demos together and 3000 for everybody.
- Your message and that summary go to Groq, and only when you use pAI. The chat is saved nowhere, not even in the browser.

## What was found and fixed

"Before" is the version without accounts, and the first version of the login.

**Critical**

1. There was no login. Anybody who could reach the backend could read, change and delete everything.

**High**

2. Rows had no owner, so two people would have shared everything.
3. Only our own code kept people apart. One forgotten filter would have been a leak. Now PostgreSQL checks it too.
4. The login key was in localStorage, where any code on the page could take it.

**Medium**

5. A stolen login key worked for 60 days. Now it changes every day, and ends after 14 days without use.
6. Easy passwords like `password123` were allowed.
7. Somebody who kept guessing could lock the real owner out.
8. Every request held one database connection while it waited for a second one. Forty requests at once made the whole app hang.
9. Requests had no maximum size, and a hundred logins at once would have filled the memory of a small server.
10. Online, a visitor could have called the backend directly and invented an internet address, to get around the limits.
11. A to-do with a line break could look like a line of the summary that pAI trusts.
12. Nobody was told about a login on a new device.

**Low**

13. Some texts had no maximum length, and strange years like 9999 were accepted.
14. Errors in the backend window could show what somebody typed.
15. There were no safety headers.
16. The list of all routes (`/docs`) would have been public.
17. A link in the news could have been `javascript:` code.
18. The same code of the authenticator app could be used twice at exactly the same moment.
19. A website could have used its own name for your computer (DNS rebinding) to talk to the backend on it.
20. Two quick saves on a new account made two rows for the settings.
21. Half an emoji in a request, or two deletes at exactly the same moment, ended in a crash instead of a clear answer.

## What is still open

- **Tracko does its own login**, and not a service like Auth0 or Google. It uses known standards and has many tests, but no outside expert has looked at it.
- **Making an account tells if an email is in use already.** Most websites do that. Logging in and "Forgot password?" don't.
- **The limits are in the memory of one server.** They start again when the server restarts, and two servers wouldn't share them.
- **Email is as strong as your inbox.** Somebody who can read your email can choose a new password. The two-step login with an app stops that.
- **A backup file without a password is readable.** Choose one when you export, or keep the file in a safe place.
- **On your own computer** the database is as safe as the computer. Turn on BitLocker or device encryption in Windows.
- **A website can't block screenshots.** "Hide the screen" only covers Tracko while you are in another app.
- **Free plans have limits.** A big attack can make the website slow or stop it for a while.

## Before it goes online

- [ ] `FRONTEND_URL` starts with `https://`, and `DATABASE_URL` has `sslmode=require`. The backend refuses to start without a safe connection
- [ ] `SECRET_KEY` and `ORIGIN_SECRET` are long and random. `render.yaml` lets Render make them up
- [ ] `ORIGIN_SECRET` is the same at Render and at Vercel, and `BACKEND_URL` is set at Vercel
- [ ] The online database is another one than the one at home, with its own password
- [ ] New keys for Groq, USDA and GNews, so the ones at home stay at home
- [ ] Two-step login is on for GitHub, Vercel, Render, Neon and your email. Those accounts can do everything
- [ ] In GitHub, under Settings, Code security: secret scanning with push protection, and Dependabot alerts

## If something goes wrong

| What | What to do |
| --- | --- |
| Somebody is in your account | Settings, Security, Your devices: log out all the others. Then change your password |
| You lost your phone | Log in with a backup code. No codes left? The owner of the server runs `python new_password.py you@example.com` |
| A key leaked | Make a new one on the website it is from, and change it at Render. The old one stops working |
| `SECRET_KEY` leaked or changed | Everybody turns the two-step login off and on again, and chooses a new PIN |
| Data is gone | Settings, My data, Import. Online, Neon can also go back in time: 6 hours on the free plan |
| Something looks strange | `python security_log.py` in the `backend` folder shows logins, wrong passwords and blocked requests |

## How it is tested

`python -m unittest` in the `backend` folder plays somebody who tries things that must not work: reading with the id of somebody else, plain SQL around our own code, another website, old keys, used codes, copied fingerprint keys, a locked app, files that are too big and an AI that was told to delete everything. GitHub runs all of it after every push, and also looks for unsafe packages and for keys in the code (`.github/workflows/checks.yml`).
