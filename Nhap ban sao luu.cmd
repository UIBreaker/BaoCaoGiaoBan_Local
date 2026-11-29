@echo off
chcp 65001 >nul
title Nhap ban sao luu Giao Ban
powershell.exe -NoLogo -NoProfile -STA -ExecutionPolicy Bypass -File "%~dp0lan-trial\launch-restore.ps1" -RestoreBackup
set "result=%errorlevel%"
pause >nul
exit /b %result%
