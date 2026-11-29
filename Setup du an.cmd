@echo off
chcp 65001 >nul
title Setup du an Giao Ban
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0lan-trial\launch-restore.ps1" -Setup
set "setup_exit=%errorlevel%"
pause >nul
exit /b %setup_exit%
