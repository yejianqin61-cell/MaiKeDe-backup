$ErrorActionPreference = 'Continue'
$base = 'C:\Users\USER\Desktop\MaikeDe'
$be = "$base\maikede-backend\apps\backend"
$out = "$base\mcp-results\r4-admin.txt"
$lines = New-Object System.Collections.Generic.List[string]
$envLine = Get-Content "$be\.env" | Where-Object { $_ -match '^DATABASE_URL=' } | Select-Object -First 1
$u = [uri]($envLine.Substring('DATABASE_URL='.Length).Trim())
$user = $u.UserInfo.Split(':')[0]
$lines.Add('auth_identity cols=' + ((docker exec maikede-pg psql -U $user -d medusa_r4_acceptance -t -A -c "select string_agg(column_name, ',') from information_schema.columns where table_name='auth_identity'" 2>&1) -join ','))
$c = ((docker exec maikede-pg psql -U $user -d medusa_r4_acceptance -t -A -c "select count(*) from auth_identity" 2>&1) -join '')
$lines.Add('auth_identity rows=' + $c)
$lines.Add('store cols=' + ((docker exec maikede-pg psql -U $user -d medusa_r4_acceptance -t -A -c "select string_agg(column_name, ',') from information_schema.columns where table_name='store'" 2>&1) -join ','))
($lines -join "`r`n") | Set-Content -Encoding utf8 $out
