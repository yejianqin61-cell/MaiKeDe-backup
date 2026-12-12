@echo off
setlocal
cd /d C:\Users\USER\Desktop\MaikeDe
set OUT=C:\Users\USER\Desktop\MaikeDe\.agent-tmp\%~1
> "%OUT%" echo [start] %DATE% %TIME%
call :run node -v
call :run npm -v
call :run git --version
call :run git log --oneline -6
call :run git status --porcelain=v1
>> "%OUT%" echo [ports]
netstat -ano | findstr /R /C:":8000 " /C:":9000 " /C:":7000 " /C:":7001 " >> "%OUT%" 2>&1
>> "%OUT%" echo [end] %DATE% %TIME%
exit /b 0

:run
>> "%OUT%" echo ^> %*
%* >> "%OUT%" 2>&1
>> "%OUT%" echo [exit=%ERRORLEVEL%]
exit /b 0