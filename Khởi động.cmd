@echo off
color 0B
title Giao Ban Binh Long - Bang dieu khien
powershell.exe -NoLogo -NoProfile -STA -ExecutionPolicy Bypass -File "%~dp0lan-trial\launch-restore.ps1" -Menu
set "result=%errorlevel%"
if not "%result%"=="0" pause >nul
exit /b %result%
