$ErrorActionPreference='Continue'
$out = 'C:\Users\USER\Desktop\MaikeDe\.agent-tmp\t4.txt'
Set-Content -Path $out -Value ('=== started ' + (Get-Date -Format o)) -Encoding utf8
'=== docker ps ===' | Add-Content $out -Encoding utf8
(docker ps --format '{{.Names}} | {{.Status}} | {{.Ports}}') 2>&1 | Add-Content $out -Encoding utf8
'=== start maikede-pg ===' | Add-Content $out -Encoding utf8
(docker start maikede-pg) 2>&1 | Add-Content $out -Encoding utf8
"rc=$LASTEXITCODE" | Add-Content $out -Encoding utf8
Start-Sleep -Seconds 8
'=== ps after ===' | Add-Content $out -Encoding utf8
(docker ps --format '{{.Names}} | {{.Status}} | {{.Ports}}') 2>&1 | Add-Content $out -Encoding utf8
'=== pg 55435 ===' | Add-Content $out -Encoding utf8
$t = Test-NetConnection -ComputerName 127.0.0.1 -Port 55435 -InformationLevel Quiet -WarningAction SilentlyContinue
"pg55435=$t" | Add-Content $out -Encoding utf8
'=== build xlsx fixture ===' | Add-Content $out -Encoding utf8
$py = 'C:\Users\USER\AppData\Local\Programs\Python\Python311\python.exe'
(& $py 'C:\Users\USER\Desktop\MaikeDe\.agent-tmp\b2xlsx\make_xlsx.py') 2>&1 | Add-Content $out -Encoding utf8
"pythonRC=$LASTEXITCODE" | Add-Content $out -Encoding utf8
'=== done ===' | Add-Content $out -Encoding utf8
