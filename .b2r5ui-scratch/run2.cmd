@echo off
chcp 65001 >nul
cd /d C:\Users\USER\Desktop\MaikeDe\maikede-backend\apps\backend
echo === DASHBOARD DIR ===
dir /b node_modules\@medusajs\dashboard
echo === MEDUSA DIR ===
dir /b .medusa 2>nul
echo === PROCESS 28424 ===
wmic process where processid=28424 get commandline /value 2>nul
echo === HEALTH ===
curl -s -o nul -w "health=%%{http_code}" http://127.0.0.1:9100/health
echo.
curl -s -o nul -w "adminpage=%%{http_code}" http://127.0.0.1:9100/app
echo.
echo === TOKEN SEARCH ===
node -e "const fs=require('fs');const p='node_modules/@medusajs';let hits=[];for(const d of fs.readdirSync(p)){const dir2=p+'/'+d+'/dist';if(!fs.existsSync(dir2))continue;const walk=(dd)=>{let es;try{es=fs.readdirSync(dd,{withFileTypes:true})}catch(e){return}for(const e of es){const f=dd+'/'+e.name;if(e.isDirectory())walk(f);else if(/\.(js|mjs)$/.test(e.name)){let s;try{s=fs.readFileSync(f,'utf8')}catch(e){continue}if(s.includes('medusa_auth_token'))hits.push(f)}}};walk(dir2)};console.log('hits=',hits.length,hits.slice(0,4))"
echo EXIT=%ERRORLEVEL%
