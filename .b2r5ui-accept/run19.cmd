@echo off
cd /d C:\Users\USER\Desktop\MaikeDe\.b2r5ui-accept
node probe-products.mjs > products.txt 2>&1
echo EXIT=%ERRORLEVEL% >> products.txt
