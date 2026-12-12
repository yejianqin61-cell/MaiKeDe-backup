@echo off
cd /d C:\Users\USER\Desktop\MaikeDe\.b2r5ui-accept
(
  echo === BEFORE ANY UI SUCCESS (current inquiry table) ===
  node db-check.cjs list
  echo EXIT=%ERRORLEVEL%
) > db-before.txt 2>&1
echo EXIT=%ERRORLEVEL% >> db-before.txt
