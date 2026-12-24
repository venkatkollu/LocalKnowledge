@echo off
rem Local KnowledgeOS launcher for Windows. Double-click to start and open the app.
setlocal
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0run.ps1" %*
pause
