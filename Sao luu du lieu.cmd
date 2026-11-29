@echo off
chcp 65001 >nul
title Sao luu du lieu Giao Ban
powershell.exe -NoLogo -NoProfile -STA -ExecutionPolicy Bypass -File "%~dp0lan-trial\launch-restore.ps1" -Backup
set "result=%errorlevel%"
pause >nul
exit /b %result%
