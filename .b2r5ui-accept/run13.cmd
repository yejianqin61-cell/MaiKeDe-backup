@echo off
cd /d C:\Users\USER\Desktop\MaikeDe
powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.LocalPort -in 55435,9100,8000 } | Select-Object LocalPort,OwningProcess | Format-Table -AutoSize" > .b2r5ui-accept\ports3.txt 2>&1
echo EXIT=%ERRORLEVEL% >> .b2r5ui-accept\ports3.txt
