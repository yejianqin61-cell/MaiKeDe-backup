@echo off
cd /d C:\Users\USER\Desktop\MaikeDe
(
  echo === WSL ===
  wsl -l -v
  echo === WHICH PSQL ===
  where psql 2>&1
  where pg_ctl 2>&1
  echo === GREP DOCS 55435 ===
  findstr /s /i /m "55435" docs\*.md maikede-backend\*.md maikede-backend\apps\backend\*.md 2>&1
) > .b2r5ui-accept\pg3.txt 2>&1
echo EXIT=%ERRORLEVEL% >> .b2r5ui-accept\pg3.txt
