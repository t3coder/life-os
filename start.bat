@echo off
rem Starts LifeOS: the backend, the frontend, and then the page in your browser.
rem Close the two black windows to stop it again.

start "LifeOS backend" /d "%~dp0backend" cmd /k "call venv\Scripts\activate && fastapi dev main.py --port 8001"
start "LifeOS frontend" /d "%~dp0frontend" cmd /k "npm run dev"

rem Give both a few seconds to start
timeout /t 6 /nobreak >nul
start "" http://localhost:5173
