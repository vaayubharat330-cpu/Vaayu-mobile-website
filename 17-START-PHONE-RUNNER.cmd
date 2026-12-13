@echo off
REM Starts the Vaayu phone runner (replaces any running copy). Keep the window open.
start "VAAYU phone runner" powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scratch\claude_transfer\phone_runner.ps1"
