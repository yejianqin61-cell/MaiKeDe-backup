@echo off
chcp 65001 >nul
cd /d C:\Users\USER\Desktop\MaikeDe
echo === GIT ===
git status --porcelain
git log -1 --oneline
echo === PORTS ===
netstat -ano | findstr /R /C:":9100 " /C:":8000 " /C:":8001 "
echo === JSSDK ===
if exist maikede-backend\apps\backend\node_modules\@medusajs\js-sdk\package.json (echo js-sdk present) else (echo js-sdk missing)
echo === TOKENKEY ===
node -e "const fs=require('fs');const p='maikede-backend/apps/backend/node_modules/@medusajs/dashboard/dist';let hits=[];const walk=d=>{let es;try{es=fs.readdirSync(d,{withFileTypes:true})}catch(e){return}for(const e of es){const f=d+'/'+e.name;if(e.isDirectory())walk(f);else if(e.name.endsWith('.js')){let s;try{s=fs.readFileSync(f,'utf8')}catch(e){continue}if(s.includes('medusa_auth_token'))hits.push(f)}}};walk(p);console.log('hits=',hits.length, hits.slice(0,3))"
echo EXIT=%ERRORLEVEL%
