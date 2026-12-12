@echo off
cd /d C:\Users\USER\Desktop\MaikeDe
echo RUN16 %DATE% %TIME% > .b2r5ui-accept\health2.txt
(
  echo === HEALTH ===
  curl -s -o nul -w "health=%%{http_code}\n" http://127.0.0.1:9100/health
  echo === PORTS ===
  powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.LocalPort -in 55435,9100,8000 } | Select-Object LocalPort,OwningProcess | Format-Table -AutoSize"
) >> .b2r5ui-accept\health2.txt 2>&1
echo EXIT=%ERRORLEVEL% >> .b2r5ui-accept\health2.txt
