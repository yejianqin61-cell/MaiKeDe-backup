@echo off
cd /d C:\Users\USER\Desktop\MaikeDe
timeout /t 45 /nobreak >nul
(
  echo === DOCKER PS ===
  "C:\Program Files\Docker\Docker\resources\bin\docker.exe" ps -a
  echo === PORT 55435 ===
  powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-NetTCPConnection -State Listen -LocalPort 55435 -ErrorAction SilentlyContinue | Select-Object LocalAddress,LocalPort,OwningProcess | Format-Table -AutoSize"
) > .b2r5ui-accept\docker.txt 2>&1
echo EXIT=%ERRORLEVEL% >> .b2r5ui-accept\docker.txt
