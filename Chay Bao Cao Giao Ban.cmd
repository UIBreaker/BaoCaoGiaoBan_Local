@echo off
chcp 65001 >nul
title Chay Bao Cao Giao Ban
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0lan-trial\launch-restore.ps1"
set "launch_exit=%errorlevel%"
pause >nul
exit /b %launch_exit%
