@echo off
cd /d C:\Users\USER\Desktop\MaikeDe
(
  "C:\Program Files\Docker\Docker\resources\bin\docker.exe" start maikede-pg
  echo START_EXIT=%ERRORLEVEL%
  timeout /t 8 /nobreak >nul
  "C:\Program Files\Docker\Docker\resources\bin\docker.exe" ps --filter name=maikede-pg
  powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-NetTCPConnection -State Listen -LocalPort 55435 -ErrorAction SilentlyContinue | Select-Object LocalPort,OwningProcess | Format-Table -AutoSize"
) > .b2r5ui-accept\pgstart.txt 2>&1
echo EXIT=%ERRORLEVEL% >> .b2r5ui-accept\pgstart.txt
