@echo off
cd /d C:\Users\USER\Desktop\MaikeDe\.b2r5ui-accept
node db-check.cjs list > db-after-quote.txt 2>&1
echo EXIT=%ERRORLEVEL% >> db-after-quote.txt
