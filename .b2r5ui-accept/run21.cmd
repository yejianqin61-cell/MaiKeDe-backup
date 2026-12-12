@echo off
cd /d C:\Users\USER\Desktop\MaikeDe
powershell -NoProfile -ExecutionPolicy Bypass -Command "$t = Get-Content -Raw '.b2r5ui-accept\backend2.log'; $t = [regex]::Replace($t, '\x1b\[[0-9;]*m', ''); ($t -split \"`n\") | Select-Object -Last 60 | Set-Content -Encoding utf8 '.b2r5ui-accept\backend-tail.txt'" > .b2r5ui-accept\run21.out 2>&1
echo EXIT=%ERRORLEVEL% >> .b2r5ui-accept\run21.out
