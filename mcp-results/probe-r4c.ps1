$out = 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-db.txt'
$lines = New-Object System.Collections.Generic.List[string]
$envFile = 'C:\Users\USER\Desktop\MaikeDe\maikede-backend\apps\backend\.env'
$dbUrl = $null
foreach ($l in Get-Content $envFile) { if ($l -match '^\s*DATABASE_URL\s*=\s*(.+)$') { $dbUrl = $matches[1].Trim().Trim('"') } }
if (-not $dbUrl) { $lines.Add('[ERR] no DATABASE_URL'); $lines | Out-File -Encoding utf8 $out; exit }
$redacted = $dbUrl -replace '://[^@]+@', '://***@'
$lines.Add("[db-url] $redacted")
try {
  $u = [uri]$dbUrl
  $user = [uri]::UnescapeDataString(($u.UserInfo -split ':')[0])
  $dbName = [uri]::UnescapeDataString($u.AbsolutePath.Trim('/'))
  $lines.Add("[db-user] $user")
  $r = docker exec maikede-pg psql -U $user -d $dbName -t -A -c "select tablename from pg_tables where schemaname='public' and (tablename ilike '%review%' or tablename ilike '%question%' or tablename ilike '%answer%')" 2>&1 | Out-String
  $lines.Add("[r4-tables] " + ($r -replace "`r?`n", ';').Trim())
  $r2 = docker exec maikede-pg psql -U $user -d $dbName -t -A -c "select tablename from pg_tables where schemaname='public' and tablename ilike '%inquiry%'" 2>&1 | Out-String
  $lines.Add("[inquiry-tables] " + ($r2 -replace "`r?`n", ';').Trim())
} catch { $lines.Add("[ERR] " + $_.Exception.Message) }
$lines | Out-File -Encoding utf8 $out
