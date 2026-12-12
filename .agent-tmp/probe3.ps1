param([string]$Out = "out.txt")
$ErrorActionPreference = "Continue"
$log = Join-Path "C:\Users\USER\Desktop\MaikeDe\.agent-tmp" $Out
$sb = New-Object System.Text.StringBuilder
function A([string]$s) { [void]$sb.AppendLine($s) }
$p = "$env:LOCALAPPDATA\Programs\DeepSeek Harness"
A "=== files"
if (Test-Path $p) {
  Get-ChildItem -Recurse -File $p -ErrorAction SilentlyContinue | Select-Object -First 120 | ForEach-Object { $_.FullName.Replace($p,"") }
} else { A "missing" }
A ""
A "=== npm global bins"
$npm = "$env:APPDATA\npm"
if (Test-Path $npm) { Get-ChildItem $npm -File | ForEach-Object { $_.Name } } else { A "no $npm" }
A ""
A "=== where-ish search for deepseek exe"
Get-ChildItem -Path "$env:LOCALAPPDATA\Programs","$env:APPDATA\npm","C:\Program Files" -Filter "*eep*" -Recurse -ErrorAction SilentlyContinue -Depth 2 | Select-Object -First 40 | ForEach-Object { $_.FullName }
[System.IO.File]::WriteAllText($log, $sb.ToString(), (New-Object System.Text.UTF8Encoding($false)))