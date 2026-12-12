$ErrorActionPreference = 'Continue'
$repo = 'C:\Users\USER\Desktop\MaikeDe'
$out = "$repo\.b2x2-scratch\30-scan.txt"
$files = @(
  "$repo\docs\tasks\phase-b2\evidence\b2r6r\scripts\b2x2-api2.mjs",
  "$repo\docs\tasks\phase-b2\evidence\b2r6r\scripts\b2x2-api2-run.txt",
  "$repo\docs\tasks\phase-b2\evidence\b2r6r\scripts\b2x2-api2-run.json",
  "$repo\docs\tasks\phase-b2\evidence\b2r6r\scripts\db-probe.ts",
  "$repo\docs\tasks\phase-b2\evidence\b2r6r\scripts\cleanup.ts",
  "$repo\docs\tasks\phase-b2\r6-recheck-2026-12-01.md",
  "$repo\docs\tasks\phase-b2\certification-publish-gate.md"
)
"# started: $((Get-Date).ToString('o'))" | Out-File -Encoding utf8 $out
foreach ($f in $files) {
  $text = Get-Content -Raw -LiteralPath $f
  $hits = [regex]::Matches($text, 'B2x2Recheck[!A-Za-z0-9]*|recheck@example\.invalid|PASSWORD\s*=\s*"|password:\s*"').Count
  "$(Split-Path $f -Leaf) size=$((Get-Item $f).Length) hits=$hits" | Out-File -Append -Encoding utf8 $out
}
"## first 3 lines of api2.mjs copy" | Out-File -Append -Encoding utf8 $out
Get-Content -LiteralPath $files[0] -TotalCount 4 | Out-File -Append -Encoding utf8 $out
"## git grep for the test password (history-safe check, whole repo HEAD tree)" | Out-File -Append -Encoding utf8 $out
Set-Location $repo
& git grep -n -I -i 'E2eAdmin2026' HEAD 2>&1 | Out-File -Append -Encoding utf8 $out
"git grep exit=$LASTEXITCODE" | Out-File -Append -Encoding utf8 $out
