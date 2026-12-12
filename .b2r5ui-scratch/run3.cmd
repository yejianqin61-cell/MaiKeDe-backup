@echo off
chcp 65001 >nul
cd /d C:\Users\USER\Desktop\MaikeDe\maikeede-backend 2>nul
cd /d C:\Users\USER\Desktop\MaikeDe\maikede-backend\apps\backend
echo === .medusa/client ===
dir /b .medusa\client 2>nul | findstr /n "." | more +0
echo === .medusa/server ===
dir /b .medusa\server 2>nul | findstr /n "." | more +0
echo === NODE PROCS ===
wmic process where "name='node.exe'" get processid,parentprocessid,commandline /format:list 2>nul | findstr /i "CommandLine ProcessId ParentProcessId"
echo === PKG ROOT ===
if exist C:\Users\USER\Desktop\MaikeDe\maikede-backend\node_modules\@medusajs\dashboard (echo dashboard yes) else (echo dashboard no)
echo EXIT=%ERRORLEVEL%
