@echo off
setlocal
cd /d "%~dp0"
echo Starting FreshTrack Supply Chain (ML Service + Express API)...
node "%~dp0scripts\startAll.js" %*
if errorlevel 1 (
  echo.
  echo FreshTrack stopped with an error. Review the message above.
  pause
)
