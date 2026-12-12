@echo off
cd /d C:\Users\USER\Desktop\MaikeDe
powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-ChildItem -Path 'C:\Users\USER','C:\ProgramData','C:\Program Files','D:\' -Filter 'pg_ctl.exe' -Recurse -ErrorAction SilentlyContinue -Force | Select-Object -First 5 -ExpandProperty FullName" > .b2r5ui-accept\pgfind.txt 2>&1
echo ---SEARCH--- >> .b2r5ui-accept\pgfind.txt
powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-ChildItem -Path 'C:\Users\USER','C:\ProgramData','C:\Program Files','D:\' -Filter 'postgres.exe' -Recurse -ErrorAction SilentlyContinue -Force | Select-Object -First 5 -ExpandProperty FullName" >> .b2r5ui-accept\pgfind.txt 2>&1
echo ---SCRATCH DIRS--- >> .b2r5ui-accept\pgfind.txt
dir /b /s .b2r5-scratch 2>nul >> .b2r5ui-accept\pgfind.txt
dir /b maikede-backend\apps\backend\.b2r5-scratch 2>nul >> .b2r5ui-accept\pgfind.txt
echo EXIT=%ERRORLEVEL% >> .b2r5ui-accept\pgfind.txt
