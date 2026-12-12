$out = 'C:\Users\USER\Desktop\MaikeDe\.agent-tmp\p18.txt'
Set-Content -Path $out -Value ('=== started ' + (Get-Date -Format o)) -Encoding utf8
$tmp = 'C:\Users\USER\Desktop\MaikeDe\.agent-tmp'
# backend
Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', "npm run dev > `"$tmp\backend.log`" 2>&1" -WorkingDirectory 'C:\Users\USER\Desktop\MaikeDe\maikede-backend\apps\backend' -WindowStyle Hidden
'backend started' | Add-Content $out -Encoding utf8
# storefront
Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', "npm run dev > `"$tmp\storefront.log`" 2>&1" -WorkingDirectory 'C:\Users\USER\Desktop\MaikeDe\maikede-storefront' -WindowStyle Hidden
'storefront started' | Add-Content $out -Encoding utf8
'--- done ---' | Add-Content $out -Encoding utf8