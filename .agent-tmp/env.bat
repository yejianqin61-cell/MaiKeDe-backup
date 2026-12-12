@echo off
cd /d C:\Users\USER\Desktop\MaikeDe
if not exist .agent-tmp mkdir .agent-tmp
(
echo === node -v
node -v
echo === npm -v
npm -v
echo === git
git --version
git log --oneline -8
echo === git status
git status --porcelain=v1
echo === ports
netstat -ano | findstr /R /C:":8000 " /C:":9000 " /C:":7000 " /C:":7001 "
) > .agent-tmp\env.txt 2>&1
echo DONE