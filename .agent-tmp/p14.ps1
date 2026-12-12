$out = 'C:\Users\USER\Desktop\MaikeDe\.agent-tmp\p14.txt'
Set-Content -Path $out -Value ('=== started ' + (Get-Date -Format o)) -Encoding utf8
Start-Process -FilePath 'C:\Program Files\Docker\Docker\Docker Desktop.exe'
"launched rc=$?" | Add-Content $out -Encoding utf8
'--- done ---' | Add-Content $out -Encoding utf8