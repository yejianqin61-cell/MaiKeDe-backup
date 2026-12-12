param([string]$Out = "out.txt")
$ErrorActionPreference = "Continue"
$log = Join-Path "C:\Users\USER\Desktop\MaikeDe\.agent-tmp" $Out
$sb = New-Object System.Text.StringBuilder
function A([string]$s) { [void]$sb.AppendLine($s) }
A "=== PATH entries"
($env:PATH -split ';') | Where-Object { $_ } | ForEach-Object { A $_ }
A ""
A "=== candidate commands"
foreach ($c in @("deepseek","deepseek-harness","dsh","ds","codex","claude")) {
  $g = Get-Command $c -ErrorAction SilentlyContinue
  if ($g) { A "$c => $($g.Source)" } else { A "$c => (not found)" }
}
A ""
A "=== npm global root"
$o = cmd /c 'npm root -g' 2>&1 | Out-String
A $o
A "=== npm list -g --depth=0"
$o = cmd /c 'npm list -g --depth=0' 2>&1 | Out-String
A $o
A "=== resources dir"
$o = cmd /c 'dir /b "C:\Users\USER\AppData\Local\Programs\DeepSeek Harness\resources"' 2>&1 | Out-String
A $o
[System.IO.File]::WriteAllText($log, $sb.ToString(), (New-Object System.Text.UTF8Encoding($false)))