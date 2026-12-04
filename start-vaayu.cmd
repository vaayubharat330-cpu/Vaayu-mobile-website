@echo off
REM Starts VAAYU (PostgreSQL, Redis, portals, backend). See start-vaayu.ps1 for options.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-vaayu.ps1" %*
