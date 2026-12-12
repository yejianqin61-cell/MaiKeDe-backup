@echo off
cd /d C:\Users\USER\Desktop\MaikeDe\.b2r5ui-accept
node seed-inquiry.mjs > seed-out.txt 2>&1
echo EXIT=%ERRORLEVEL% >> seed-out.txt
