$out = 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-pool.txt'
$lines = New-Object System.Collections.Generic.List[string]
$files = @('C:\Users\USER\Desktop\MaikeDe\maikede-backend\apps\backend\.env', 'C:\Users\USER\Desktop\MaikeDe\maikede-backend\apps\backend\env.txt', 'C:\Users\USER\Desktop\MaikeDe\maikede-backend\.env')
foreach ($f in $files) { if (Test-Path $f) { $lines.Add("file=$f"); foreach ($l in Get-Content $f) { if ($l -match 'DATABASE_URL|DB_') { $lines.Add('  ' + ($l -replace '://[^@]+@', '://***@')) } } } }
$r = docker port maikede-pg 2>&1 | Out-String
$lines.Add('[ports] ' + ($r -replace "`r?`n", ' | '))
$r2 = docker inspect maikede-pg --format '{{range .NetworkSettings.Ports}}{{.}}{{end}}' 2>&1 | Out-String
$lines.Add('[inspect] ' + $r2.Trim())
$r3 = docker exec maikede-pg sh -c "env | grep -i postgres" 2>&1 | Out-String
$lines.Add('[container-env] ' + ($r3 -replace "`r?`n", ' | '))
$lines | Out-File -Encoding utf8 $out
"done" | Out-File -Append -Encoding utf8 $out
