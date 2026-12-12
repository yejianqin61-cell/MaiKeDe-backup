$ErrorActionPreference = 'Continue'
$out = 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-db-auth.txt'
$lines = New-Object System.Collections.Generic.List[string]
foreach ($pw in @('medusa', 'wrongpw')) {
  foreach ($h in @('127.0.0.1', 'localhost')) {
    try {
      $r = docker exec -e "PGPASSWORD=$pw" maikede-pg psql -h $h -U medusa -d medusa_maikede -t -A -c "select 'ok-' || current_user" 2>&1 | Out-String
      $lines.Add("host=$h pw=$pw :: " + ($r -replace "`r?`n", ' ').Trim())
    } catch { $lines.Add("host=$h pw=$pw ERR " + $_.Exception.Message) }
  }
}
$lines | Out-File -Encoding utf8 $out
"done" | Out-File -Append -Encoding utf8 $out
