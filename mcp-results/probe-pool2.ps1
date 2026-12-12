$out = 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-db-attempts.txt'
$lines = New-Object System.Collections.Generic.List[string]
try { $lines.Add('tcp55435=' + (Test-NetConnection -ComputerName 127.0.0.1 -Port 55435 -InformationLevel Quiet -WarningAction SilentlyContinue)) } catch { $lines.Add('tcp55435=err ' + $_.Exception.Message) }
$lines.Add('tcp5432=' + (Test-NetConnection -ComputerName 127.0.0.1 -Port 5432 -InformationLevel Quiet -WarningAction SilentlyContinue))
$envFile = 'C:\Users\USER\Desktop\MaikeDe\maikede-backend\apps\backend\.env'
foreach ($l in Get-Content $envFile) { if ($l -match '^\s*DATABASE_URL\s*=\s*(.+)$') { $env:DATABASE_URL = $matches[1].Trim().Trim('"') } }
$lines.Add('url-port=' + ([uri]$env:DATABASE_URL).Port + ' pwlen-env=' + (($env:DATABASE_URL -split ':')[2].Split('@')[0].Length))
# Compare .env password to POSTGRES_PASSWORD medusa
$pw = ([uri]$env:DATABASE_URL).UserInfo.Split(":")[1]
$lines.Add('env-pw-equals-medusa=' + ($pw -eq 'medusa'))
$lines | Out-File -Encoding utf8 $out
"done" | Out-File -Append -Encoding utf8 $out