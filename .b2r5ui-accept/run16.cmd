@echo off
cd /d C:\Users\USER\Desktop\MaikeDe
timeout /t 60 /nobreak >nul
(
  echo === HEALTH ===
  curl -s -o nul -w "health=%%{http_code}\n" http://127.0.0.1:9100/health
  echo === STORE PAGE ===
  curl -s -o nul -w "dk_home=%%{http_code}\n" http://127.0.0.1:8000/dk
) > .b2r5ui-accept\health2.txt 2>&1
echo EXIT=%ERRORLEVEL% >> .b2r5ui-accept\health2.txt
