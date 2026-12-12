@echo off
cd /d C:\Users\USER\Desktop\MaikeDe
powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-NetTCPConnection -State Listen | Where-Object { @(8000,9000,9100,9400) -contains $_.LocalPort } | Select-Object LocalAddress,LocalPort,OwningProcess | Sort-Object LocalPort | Format-Table -AutoSize" > .b2r5ui-accept\ports2.txt 2>&1
echo EXIT=%ERRORLEVEL% >> .b2r5ui-accept\ports2.txt
