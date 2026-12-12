@echo off
chcp 65001 >nul
cd /d C:\Users\USER\Desktop\MaikeDe\maikede-backend\apps\backend
call npx tsc --noEmit -p src/admin/tsconfig.json
echo ADMIN_TSC_EXIT=%ERRORLEVEL%
