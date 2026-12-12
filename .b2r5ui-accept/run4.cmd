@echo off
cd /d C:\Users\USER\Desktop\MaikeDe
(
  echo === TEMPLATE DIFF ===
  git show 4b0f812 -- maikede-storefront/src/modules/products/templates/index.tsx
  echo === CONFIG DIFF ===
  git show 4b0f812 -- maikede-storefront/src/lib/config.ts
  echo === STORE ROUTE LIST ===
  dir /s /b maikede-backend\apps\backend\src\api\store\inquiries maikede-backend\apps\backend\src\api\admin\inquiries
) > .b2r5ui-accept\diff.txt 2>&1
echo EXIT=%ERRORLEVEL% >> .b2r5ui-accept\diff.txt
