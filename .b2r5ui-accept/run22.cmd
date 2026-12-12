@echo off
cd /d C:\Users\USER\Desktop\MaikeDe\.b2r5ui-accept
(
  echo === PREFLIGHT OPTIONS ===
  curl -s -i -X OPTIONS http://127.0.0.1:9100/store/inquiries -H "Origin: http://localhost:8000" -H "Access-Control-Request-Method: POST" -H "Access-Control-Request-Headers: content-type,x-publishable-api-key"
  echo.
  echo === GET REGIONS WITH ORIGIN ===
  curl -s -i "http://127.0.0.1:9100/store/regions" -H "Origin: http://localhost:8000" -o headers-regions.txt -D headers-dump.txt
  type headers-dump.txt
) > cors.txt 2>&1
echo EXIT=%ERRORLEVEL% >> cors.txt
