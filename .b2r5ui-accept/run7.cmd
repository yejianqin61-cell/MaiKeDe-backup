@echo off
cd /d C:\Users\USER\Desktop\MaikeDe
powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-Service | Where-Object { $_.Name -match 'postgre|sql' -or $_.DisplayName -match 'postgre' } | Select-Object Name,Status,StartType | Format-Table -AutoSize" > .b2r5ui-accept\pg.txt 2>&1
echo ---BIN--- >> .b2r5ui-accept\pg.txt
powershell -NoProfile -ExecutionPolicy Bypass -Command "@('C:\Program Files\PostgreSQL','C:\PostgreSQL','C:\pg','C:\Users\USER\AppData\Local\PostgreSQL','C:\tools') | ForEach-Object { if (Test-Path $_) { $_ ; Get-ChildItem $_ -Depth 1 -ErrorAction SilentlyContinue | Select-Object -ExpandProperty FullName } }" >> .b2r5ui-accept\pg.txt 2>&1
echo ---DOCKER--- >> .b2r5ui-accept\pg.txt
docker ps -a 2>&1 >> .b2r5ui-accept\pg.txt
echo EXIT=%ERRORLEVEL% >> .b2r5ui-accept\pg.txt
