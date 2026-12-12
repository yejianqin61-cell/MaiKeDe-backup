@echo off
cd /d C:\Users\USER\Desktop\MaikeDe
powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-Content -Path '.b2r5ui-accept\backend2.log' -Tail 40" > .b2r5ui-accept\backend-tail.txt 2>&1
echo EXIT=%ERRORLEVEL% >> .b2r5ui-accept\backend-tail.txt
