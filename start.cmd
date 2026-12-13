@echo off
setlocal
set "POINTPILOT_DIR=%~dp0"
if not exist "%POINTPILOT_DIR%app.py" set "POINTPILOT_DIR=C:\Programming\python\Vibecoded\reward-point-deal-finder\"
if not exist "%POINTPILOT_DIR%app.py" (
    echo PointPilot could not find app.py.
    echo Run start.cmd from the reward-point-deal-finder project folder.
    pause
    exit /b 1
)
py -3 "%POINTPILOT_DIR%app.py" --reuse %*
set "POINTPILOT_EXIT=%ERRORLEVEL%"
if not "%POINTPILOT_EXIT%"=="0" pause
exit /b %POINTPILOT_EXIT%
