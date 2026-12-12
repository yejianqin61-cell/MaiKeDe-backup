param([string]$Out = "out.txt")
$ErrorActionPreference = "Continue"
$log = Join-Path "C:\Users\USER\Desktop\MaikeDe\.agent-tmp" $Out
$sb = New-Object System.Text.StringBuilder
function A([string]$s) { [void]$sb.AppendLine($s) }
A "=== dsh --version"
A (cmd /c 'dsh --version 2>&1' | Out-String)
A "=== dsh --help"
A (cmd /c 'dsh --help 2>&1' | Out-String)
A "=== dsh status?"
A (cmd /c 'dsh whoami 2>&1' | Out-String)
[System.IO.File]::WriteAllText($log, $sb.ToString(), (New-Object System.Text.UTF8Encoding($false)))