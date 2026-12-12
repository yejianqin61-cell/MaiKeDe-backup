$ErrorActionPreference = 'Continue'
$base = 'C:\Users\USER\Desktop\MaikeDe'
$ev = "$base\docs\tasks\phase-b2\evidence\b2r4"
$out = "$base\mcp-results\r4-commit2.txt"
$lines = New-Object System.Collections.Generic.List[string]
Set-Location $base
git -C $base rm --cached -q -- "docs/tasks/phase-b2/evidence/b2r4/r4-env.json" *>$null
if (Test-Path "$ev\r4-env.json") { Remove-Item "$ev\r4-env.json" -Force }
$lines.Add('removed r4-env.json (dead bootstrap experiment, no evidence)')
if (Test-Path "$ev\run-discover.txt") {
  $c = Get-Content -Raw "$ev\run-discover.txt"
  $lines.Add('run-discover.txt first line: ' + ($c -split "`n")[0])
}
$lines.Add('--- staged now ---')
$lines.Add((git -C $base diff --cached --name-only 2>&1) -join "`n")
($lines -join "`r`n") | Set-Content -Encoding utf8 $out
