@echo off
cd /d C:\Users\USER\Desktop\MaikeDe
(
  echo === MIDDLEWARES ===
  type maikede-backend\apps\backend\src\api\middlewares.ts
  echo === ADMIN QUOTE ROUTE ===
  type maikede-backend\apps\backend\src\api\admin\inquiries\[id]\quote\route.ts
) > .b2r5ui-accept\routes.txt 2>&1
echo EXIT=%ERRORLEVEL% >> .b2r5ui-accept\routes.txt
