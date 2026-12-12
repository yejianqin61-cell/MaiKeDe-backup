@echo off
cd /d "C:\Users\USER\Desktop\MaikeDe\maikede-backend\apps\backend"
set DATABASE_URL=postgres://medusa:medusa@127.0.0.1:55435/medusa_r4_acceptance
set PORT=9610
set NODE_ENV=development
call npx medusa db:migrate > "C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-migrate.log" 2>&1
call npm run dev > "C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-server.log" 2>&1
