$ErrorActionPreference = 'Continue'
$out = 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-db-attempts.txt'
$lines = New-Object System.Collections.Generic.List[string]
$tryList = @('medusa', 'postgres', 'maikede', 'admin')
foreach ($pw in $tryList) {
  $r = docker exec -e "PGPASSWORD=$pw" maikede-pg psql -U medusa -d medusa_maikede -t -A -c "select current_user" 2>&1 | Out-String
  $ok = $r.Trim() -eq 'medusa'
  $lines.Add("pw=$pw ok=$ok msg=" + ($r -replace "`r?`n", ' '))
  if ($ok) { break }
}
$lines | Out-File -Encoding utf8 $out
"done" | Out-File -Append -Encoding utf8 $out
