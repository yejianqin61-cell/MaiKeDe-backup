@echo off
cd /d C:\Users\USER\Desktop\MaikeDe
timeout /t 25 /nobreak >nul
(
  echo === HEALTH ===
  curl -s -o nul -w "health=%%{http_code}\n" http://127.0.0.1:9100/health
  echo === STOREFRONT ===
  curl -s -o nul -w "home=%%{http_code}\n" http://127.0.0.1:8000/dk
) > .b2r5ui-accept\health.txt 2>&1
echo EXIT=%ERRORLEVEL% >> .b2r5ui-accept\health.txt
