@echo off
rem Starts LifeOS: the backend, the frontend, and then the page in your browser.
rem Close the two black windows to stop it again.

set BACKEND=http://127.0.0.1:8001/health
set FRONTEND=http://localhost:5173

rem Start each one, but only if it isn't running already
curl -s -o nul -m 3 %BACKEND% || start "LifeOS backend" /d "%~dp0backend" cmd /k "call venv\Scripts\activate && fastapi dev main.py --port 8001"
curl -s -o nul -m 3 %FRONTEND% || start "LifeOS frontend" /d "%~dp0frontend" cmd /k "npm run dev"

rem Wait until both answer, because some days they need longer. Give up after 60 tries
echo Starting LifeOS. The page opens by itself when it is ready...
set TRIES=0
:wait
curl -s -o nul -m 3 %BACKEND% && curl -s -o nul -m 3 %FRONTEND% && goto ready
set /a TRIES+=1
if %TRIES% geq 60 goto failed
timeout /t 1 /nobreak >nul
goto wait

:ready
start "" %FRONTEND%
exit /b

:failed
echo LifeOS did not start. Look for an error in the two other black windows.
pause
