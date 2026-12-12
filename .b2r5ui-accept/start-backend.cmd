@echo off
cd /d C:\Users\USER\Desktop\MaikeDe\maikede-backend\apps\backend
echo START %DATE% %TIME% > C:\Users\USER\Desktop\MaikeDe\.b2r5ui-accept\backend.log
call npm run dev >> C:\Users\USER\Desktop\MaikeDe\.b2r5ui-accept\backend.log 2>&1
echo EXITED %ERRORLEVEL% %DATE% %TIME% >> C:\Users\USER\Desktop\MaikeDe\.b2r5ui-accept\backend.log
