@echo off
REM ===========================================================
REM   SEO Tool - double-click this file.
REM ===========================================================
REM
REM It sets the app up the first time, and opens the control
REM panel after that. The panel has every button: start, stop,
REM update, back up, restore.
REM
REM This was an .hta window until December 2026. Antivirus programs
REM treat a script in an .hta that starts PowerShell as an attack,
REM because that is what real attacks look like, and Bitdefender
REM deleted the file (issue #75). This does the same job in plain
REM sight.

setlocal
title SEO Tool
cd /d "%~dp0"
set "SYS=%~dp0_system"

if not exist "%SYS%\package.json" goto incomplete
if not exist "%SYS%\_system-scripts\panel-windows.ps1" goto incomplete

if exist "%SYS%\node_modules" goto panel

echo.
echo   Welcome. Nothing is installed yet, so this sets it up first.
echo   It takes 3 to 10 minutes, needs the internet, and does not
echo   need administrator rights. Nothing is added outside this folder.
echo.
echo   To cancel, close this window. Otherwise:
pause
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%SYS%\_system-scripts\install-windows.ps1"
exit /b %errorlevel%

:panel
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%SYS%\_system-scripts\panel-windows.ps1"
exit /b %errorlevel%

:incomplete
echo.
echo   Some files are missing next to this one.
echo.
echo   If you opened this from inside the ZIP: right-click the ZIP,
echo   choose "Extract All", then open this file in the new folder.
echo   Otherwise the ZIP was only partly extracted. Extract it again.
echo.
pause
exit /b 1
