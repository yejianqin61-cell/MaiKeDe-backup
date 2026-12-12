param([string]$Out = "out.txt")
$ErrorActionPreference = "Continue"
$log = Join-Path "C:\Users\USER\Desktop\MaikeDe\.agent-tmp" $Out
$sb = New-Object System.Text.StringBuilder
function A([string]$s) { [void]$sb.AppendLine($s) }
A "=== DSH_HOME env: [$env:DSH_HOME]"
$home1 = if ($env:DSH_HOME) { $env:DSH_HOME } else { Join-Path $env:USERPROFILE ".dsh" }
A "=== resolved: $home1 exists=$(Test-Path $home1)"
if (Test-Path $home1) { Get-ChildItem $home1 -Force | ForEach-Object { A ("  " + $_.Name) } }
$pdir = Join-Path $home1 "profiles"
if (Test-Path $pdir) { A "=== profiles:"; Get-ChildItem $pdir -Force | ForEach-Object { A ("  " + $_.Name) } }
A ""
A "=== headless --help"
A (cmd /c 'dsh headless --help 2>&1' | Out-String)
[System.IO.File]::WriteAllText($log, $sb.ToString(), (New-Object System.Text.UTF8Encoding($false)))