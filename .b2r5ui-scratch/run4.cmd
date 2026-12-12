@echo off
chcp 65001 >nul
cd /d C:\Users\USER\Desktop\MaikeDe\maikede-backend
echo === JSSDK ===
if exist node_modules\@medusajs\js-sdk\package.json (echo js-sdk present) else (echo js-sdk missing)
echo === DASHBOARD FILES ===
dir /b node_modules\@medusajs\dashboard
echo === TOKEN SEARCH ===
node -e "const fs=require('fs');const p='node_modules/@medusajs/dashboard';let hits=[];const walk=(dd)=>{let es;try{es=fs.readdirSync(dd,{withFileTypes:true})}catch(e){return}for(const e of es){const f=dd+'/'+e.name;if(e.isDirectory()){if(e.name==='node_modules')continue;walk(f)}else if(/\.(js|mjs|tsx?)$/.test(e.name)){let s;try{s=fs.readFileSync(f,'utf8')}catch(e){continue}if(s.includes('medusa_auth_token')||s.includes('auth_token'))hits.push(f)}}};walk(p);console.log('hits=',hits.length,hits.slice(0,5))"
echo === SDK CLIENT ===
node -e "const fs=require('fs');const p='node_modules/@medusajs/js-sdk/dist';let hits=[];const walk=(dd)=>{let es;try{es=fs.readdirSync(dd,{withFileTypes:true})}catch(e){return}for(const e of es){const f=dd+'/'+e.name;if(e.isDirectory())walk(f);else if(/\.(js|mjs)$/.test(e.name)){let s;try{s=fs.readFileSync(f,'utf8')}catch(e){continue}if(s.includes('auth_token'))hits.push(f)}}};walk(p);console.log('hits=',hits.length,hits.slice(0,5))"
echo EXIT=%ERRORLEVEL%
