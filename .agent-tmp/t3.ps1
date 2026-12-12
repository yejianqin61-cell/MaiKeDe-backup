$ErrorActionPreference='Continue'
$out = 'C:\Users\USER\Desktop\MaikeDe\.agent-tmp\t3.txt'
Set-Content -Path $out -Value ('=== started ' + (Get-Date -Format o)) -Encoding utf8
'=== postgres processes ===' | Add-Content $out -Encoding utf8
Get-Process -Name postgres -ErrorAction SilentlyContinue | Select-Object -First 5 Id,ProcessName | ForEach-Object { "pid=$($_.Id) $($_.ProcessName)" } | Add-Content $out -Encoding utf8
'=== postgres services ===' | Add-Content $out -Encoding utf8
Get-Service | Where-Object { $_.Name -match 'postgres|docker' } | ForEach-Object { "$($_.Name) $($_.Status) $($_.StartType)" } | Add-Content $out -Encoding utf8
'=== docker ps ===' | Add-Content $out -Encoding utf8
(docker ps -a --format "{{.Names}} {{.Image}} {{.Status}} {{.Ports}}") 2>&1 | Add-Content $out -Encoding utf8
'=== listening 55435 ===' | Add-Content $out -Encoding utf8
(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.LocalPort -eq 55435 } | ForEach-Object { "pid=$($_.OwningProcess)" }) 2>&1 | Add-Content $out -Encoding utf8
'=== probe: previous docker usage in scratch logs ===' | Add-Content $out -Encoding utf8
Get-ChildItem 'C:\Users\USER\Desktop\MaikeDe\.agent-tmp' -File -Include *.ps1,*.bat,*.txt -Recurse | Select-String -Pattern 'docker|pg_ctl|55435' -ErrorAction SilentlyContinue | ForEach-Object { $_.Filename + ':' + $_.LineNumber + ': ' + $_.Line.Trim() } | Select-Object -First 25 | Add-Content $out -Encoding utf8
'=== done ===' | Add-Content $out -Encoding utf8
