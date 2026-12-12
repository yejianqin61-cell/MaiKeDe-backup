@echo off
setlocal
cd /d C:\Users\USER\Desktop\MaikeDe\maikede-backend\apps\backend
taskkill /PID 29040 /T /F > C:\Users\USER\Desktop\MaikeDe\.b2r6fix\30-kill-server.txt 2>&1
taskkill /PID 29764 /T /F >> C:\Users\USER\Desktop\MaikeDe\.b2r6fix\30-kill-server.txt 2>&1
taskkill /PID 28836 /T /F >> C:\Users\USER\Desktop\MaikeDe\.b2r6fix\30-kill-server.txt 2>&1
timeout /t 3 /nobreak > nul
start "r6fix-dev" /b cmd /c "node ..\..\node_modules\@medusajs\cli\cli.js develop > %1 2>&1"
echo SERVER_LAUNCHED %1
