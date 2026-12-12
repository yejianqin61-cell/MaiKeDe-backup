@echo off
chcp 65001 >nul
cd /d C:\Users\USER\Desktop\MaikeDe\maikede-storefront
call npx tsc --noEmit
echo TSC_EXIT=%ERRORLEVEL%
