@echo off
cd /d "C:\Users\USER\Desktop\MaikeDe\maikede-backend\apps\backend"
set DATABASE_URL=postgres://medusa:medusa@127.0.0.1:55435/medusa_r4_acceptance
set PORT=9610
call npx medusa develop --require ../../mcp-results/r4-envdiag.js > "C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-audit-run.log" 2>&1
echo exit=%ERRORLEVEL% >> "C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-audit-run.log"
