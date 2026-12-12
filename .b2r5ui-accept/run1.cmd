@echo off
cd /d C:\Users\USER\Desktop\MaikeDe
(
  echo === HEAD ===
  git rev-parse HEAD
  echo === LOG ===
  git log --oneline -12
  echo === STATUS ===
  git status --porcelain=v1
  echo === SHOW 4b0f812 STAT ===
  git show --stat --oneline 4b0f812
) > .b2r5ui-accept\git.txt 2>&1
echo EXIT=%ERRORLEVEL% >> .b2r5ui-accept\git.txt
