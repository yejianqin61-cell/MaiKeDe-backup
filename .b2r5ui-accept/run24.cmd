@echo off
cd /d C:\Users\USER\Desktop\MaikeDe\.b2r5ui-accept
node db-check.cjs list > db-before.txt 2>&1
echo EXIT=%ERRORLEVEL% >> db-before.txt
type db-before.txt
