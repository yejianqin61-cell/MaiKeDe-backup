$ErrorActionPreference = "Continue"
$repo = "C:\Users\USER\Desktop\MaikeDe"
$out  = Join-Path $repo ".b2crlf-fix\00-probe.txt"
$log  = New-Object System.Collections.Generic.List[string]
function Run($label, $cwd, $cmd) {
  $log.Add("=== $label (cwd=$cwd)")
  Push-Location $cwd
  $res = & cmd /c "$cmd 2>&1"
  $code = $LASTEXITCODE
  $res | ForEach-Object { $log.Add([string]$_) }
  $log.Add("=== exit=$code")
  Pop-Location
}
Run "git-status" $repo "git status --short"
Run "git-log" $repo "git log --oneline -3"
Run "node-npm" $repo "node -v & npm -v"
Run "pg-port" $repo "powershell -NoProfile -Command ""(Test-NetConnection -ComputerName 127.0.0.1 -Port 55435 -InformationLevel Quiet)"""
Run "b2-files" (Join-Path $repo "maikede-backend\apps\backend") "git status --short -- src/scripts"
[System.IO.File]::WriteAllText($out, ($log -join "`r`n"), [System.Text.UTF8Encoding]::new($false))
Write-Host "WROTE $out"
