@echo off
cd /d C:\Users\USER\Desktop\MaikeDe
(
  echo === DOCKER EXE ===
  if exist "C:\Program Files\Docker\Docker\Docker Desktop.exe" echo FOUND-DESKTOP
  where docker 2>&1
  echo === GREP DOCKER IN DOCS ===
  findstr /s /i /m "docker run" docs\*.md maikede-backend\apps\backend\README.md 2>&1
  echo === 55435 CONTEXT ===
  findstr /s /i /c:"55435" docs\tasks\phase-b2\r6-recheck-2026-12-01.md 2>&1
) > .b2r5ui-accept\pg4.txt 2>&1
echo EXIT=%ERRORLEVEL% >> .b2r5ui-accept\pg4.txt
