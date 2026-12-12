@echo off
cd /d C:\Users\USER\Desktop\MaikeDe
(
  echo === PORTS ===
  netstat -ano ^| findstr LISTENING ^| findstr /R ":8000 :9000 :9100 :9400 :5173"
  echo === NODE ===
  tasklist /FI "IMAGENAME eq node.exe" /FO TABLE
  echo === STOREFRONT ENV ===
  type maikede-storefront\.env.local 2>nul
) > .b2r5ui-accept\ports.txt 2>&1
echo EXIT=%ERRORLEVEL% >> .b2r5ui-accept\ports.txt
