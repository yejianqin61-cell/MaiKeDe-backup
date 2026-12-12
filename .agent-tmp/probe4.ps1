param([string]$Out = "out.txt")
$ErrorActionPreference = "Continue"
$log = Join-Path "C:\Users\USER\Desktop\MaikeDe\.agent-tmp" $Out
$sb = New-Object System.Text.StringBuilder
function A([string]$s) { [void]$sb.AppendLine($s) }
A "=== process 31608 commandline"
Get-CimInstance Win32_Process -Filter "ProcessId=31608" | ForEach-Object { $_.ExecutablePath + " | " + $_.CommandLine }
A ""
A "=== deepseek harness dir listing (cmd dir)"
$o = cmd /c 'dir /b "C:\Users\USER\AppData\Local\Programs\DeepSeek Harness"' 2>&1 | Out-String
A $o
A ""
A "=== process 6172 (9100) commandline"
Get-CimInstance Win32_Process -Filter "ProcessId=6172" | ForEach-Object { $_.ExecutablePath + " | " + $_.CommandLine }
A ""
A "=== storefront dir head"
Get-ChildItem "C:\Users\USER\Desktop\MaikeDe\maikede-storefront" -Force | ForEach-Object { $_.Name }
[System.IO.File]::WriteAllText($log, $sb.ToString(), (New-Object System.Text.UTF8Encoding($false)))