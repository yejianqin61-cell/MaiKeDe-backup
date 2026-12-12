@echo off
cd /d C:\Users\USER\Desktop\MaikeDe
(
  echo === TASKLIST PG ===
  tasklist /FI "IMAGENAME eq postgres.exe" /FO TABLE
  echo === PORTS ALL LISTEN 55xxx ===
  powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-NetTCPConnection -State Listen | Where-Object { $_.LocalPort -ge 55000 -and $_.LocalPort -le 56000 } | Select-Object LocalAddress,LocalPort,OwningProcess | Format-Table -AutoSize"
) > .b2r5ui-accept\pg2.txt 2>&1
echo EXIT=%ERRORLEVEL% >> .b2r5ui-accept\pg2.txt
