@echo off
rem Starts Tracko: the backend, the frontend, and then the page in your browser.
rem Close the two black windows to stop it again.

set BACKEND=http://127.0.0.1:8001/health
set FRONTEND=http://localhost:5173

rem Some updates need a new package. This installs it by itself, but only if the list has changed
fc /b "%~dp0backend\requirements.txt" "%~dp0backend\venv\installed.txt" >nul 2>nul && goto start
echo This version of Tracko needs a few new packages.
echo Is Tracko still running in other black windows? Then close those first, but not this one.
pause
echo Installing. This takes a minute, and only this one time...
"%~dp0backend\venv\Scripts\python" -m pip install -q --disable-pip-version-check -r "%~dp0backend\requirements.txt" || goto noinstall
copy /y "%~dp0backend\requirements.txt" "%~dp0backend\venv\installed.txt" >nul

:start

rem Start each one, but only if it isn't running already
curl -s -o nul -m 3 %BACKEND% || start "Tracko backend" /d "%~dp0backend" cmd /k "call venv\Scripts\activate && fastapi dev main.py --port 8001"
curl -s -o nul -m 3 %FRONTEND% || start "Tracko frontend" /d "%~dp0frontend" cmd /k "npm run dev"

rem Wait until the page can reach the backend, because some days that takes longer. Give up after 60 tries
echo Starting Tracko. The page opens by itself when it is ready...
set TRIES=0
:wait
curl -s -o nul -m 3 -w "%%{content_type}" %FRONTEND%/api/health | findstr json >nul && goto ready
set /a TRIES+=1
if %TRIES% geq 60 goto failed
timeout /t 1 /nobreak >nul
goto wait

:ready
start "" %FRONTEND%
exit /b

:noinstall
echo The packages could not be installed. Check your internet, and try again.
pause
exit /b

:failed
echo Tracko did not start. Close the two other black windows and try again.
echo Still nothing? Then look for an error in those windows.
pause
