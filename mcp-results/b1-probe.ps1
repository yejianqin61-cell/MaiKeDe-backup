$ErrorActionPreference = "Continue"
$log = "C:\Users\USER\Desktop\MaikeDe\mcp-results\b1-probe.log"
"=== probe $(Get-Date -Format o) ===" | Out-File -FilePath $log -Encoding utf8
"--- codex cli ---" | Out-File -Append $log -Encoding utf8
$c = Get-Command codex -ErrorAction SilentlyContinue
if ($c) { "codex at: $($c.Source)" | Out-File -Append $log -Encoding utf8 } else { "codex: NOT FOUND on PATH" | Out-File -Append $log -Encoding utf8 }
"--- npm/npx/node ---" | Out-File -Append $log -Encoding utf8
foreach ($t in @("node","npm","npx","git","psql")) {
  $cmd = Get-Command $t -ErrorAction SilentlyContinue
  if ($cmd) { "$t : $($cmd.Source)" | Out-File -Append $log -Encoding utf8 } else { "$t : NOT FOUND" | Out-File -Append $log -Encoding utf8 }
}
"--- git status ---" | Out-File -Append $log -Encoding utf8
Push-Location "C:\Users\USER\Desktop\MaikeDe"
git rev-parse --show-toplevel 2>&1 | Out-File -Append $log -Encoding utf8
git status --short 2>&1 | Out-File -Append $log -Encoding utf8
"--- git log ---" | Out-File -Append $log -Encoding utf8
git log --oneline -5 2>&1 | Out-File -Append $log -Encoding utf8
"--- git identity ---" | Out-File -Append $log -Encoding utf8
git config user.name 2>&1 | Out-File -Append $log -Encoding utf8
git config user.email 2>&1 | Out-File -Append $log -Encoding utf8
Pop-Location
"=== done ===" | Out-File -Append $log -Encoding utf8
