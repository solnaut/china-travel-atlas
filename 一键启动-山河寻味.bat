@echo off
setlocal
set "TITLE=%~n0"
set "TITLE=%TITLE:~5%"
set "ATLAS_EXE=%~dp0release\%TITLE%\%TITLE%.exe"
if exist "%ATLAS_EXE%" (
    start "" "%ATLAS_EXE%" %*
    exit /b
)
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0launcher\launcher.ps1" %*
if errorlevel 1 pause
