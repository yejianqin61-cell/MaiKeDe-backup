@echo off
cd /d C:\Users\USER\Desktop\MaikeDe
timeout /t 50 /nobreak >nul
powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.LocalPort -in 9100 } | Select-Object LocalPort,OwningProcess | Format-Table -AutoSize" > .b2r5ui-accept\ports4.txt 2>&1
echo EXIT=%ERRORLEVEL% >> .b2r5ui-accept\ports4.txt