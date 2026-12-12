@echo off
chcp 65001 >nul
cd /d C:\Users\USER\Desktop\MaikeDe\maikede-backend
node -e "const fs=require('fs');const s=fs.readFileSync('node_modules/@medusajs/js-sdk/dist/esm/client.js','utf8');const i=s.indexOf('medusa_auth_token');console.log(i<0?'not found':JSON.stringify(s.slice(Math.max(0,i-300),i+300)))"
echo === ROUTES ===
dir /b node_modules\@medusajs\dashboard\src\routes
echo EXIT=%ERRORLEVEL%
