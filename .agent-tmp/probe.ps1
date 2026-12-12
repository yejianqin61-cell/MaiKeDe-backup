param([string]$Out = "out.txt")
$ErrorActionPreference = "Continue"
Set-Location "C:\Users\USER\Desktop\MaikeDe"
$log = Join-Path "C:\Users\USER\Desktop\MaikeDe\.agent-tmp" $Out
"=== started $(Get-Date -Format o)" | Out-File -FilePath $log -Encoding utf8
function Run([string]$label, [scriptblock]$sb) {
  "`n--- $label" | Out-File -FilePath $log -Append -Encoding utf8
  $global:LASTEXITCODE = 0
  & $sb *>&1 | Out-File -FilePath $log -Append -Encoding utf8
  "--- exit=$LASTEXITCODE ($label)" | Out-File -FilePath $log -Append -Encoding utf8
}
Run "node -v" { node -v }
Run "npm -v" { npm -v }
Run "git version" { git --version }
Run "git log" { git log --oneline -6 }
Run "git status" { git status --porcelain=v1 }
Run "ports" { netstat -ano | Select-String -Pattern ":8000 |:9000 |:7000 |:7001 " }
"=== done $(Get-Date -Format o)" | Out-File -FilePath $log -Append -Encoding utf8