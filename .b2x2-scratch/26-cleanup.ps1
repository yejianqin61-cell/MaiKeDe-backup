$ErrorActionPreference = 'Continue'
$repo = 'C:\Users\USER\Desktop\MaikeDe'
$scratch = "$repo\.b2x2-scratch"
$out = "$scratch\26-cleanup.txt"
"# started: $((Get-Date).ToString('o'))" | Out-File -Encoding utf8 $out
Set-Location "$repo\maikede-backend\apps\backend"
$env:B2X2_DB_OUT = "$scratch\27-db-cleanup.json"
& npx medusa exec ./.b2x2-scratch/cleanup.ts *>&1 | Out-File -Append -Encoding utf8 "$scratch\27-db-cleanup.txt"
"# cleanup exit code: $LASTEXITCODE" | Out-File -Append -Encoding utf8 $out
"## leftover listeners" | Out-File -Append -Encoding utf8 $out
foreach ($p in 8000, 8001, 9100, 9300) {
  $c = Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue
  if ($c) {
    $proc = Get-Process -Id $c[0].OwningProcess -ErrorAction SilentlyContinue
    "$p LISTEN pid=$($c[0].OwningProcess) $($proc.ProcessName)" | Out-File -Append -Encoding utf8 $out
  } else {
    "$p closed" | Out-File -Append -Encoding utf8 $out
  }
}
"# finished: $((Get-Date).ToString('o'))" | Out-File -Append -Encoding utf8 $out
