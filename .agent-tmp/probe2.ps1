param([string]$Out = "out.txt")
$ErrorActionPreference = "Continue"
$root = "C:\Users\USER\Desktop\MaikeDe"
$log = Join-Path "$root\.agent-tmp" $Out
$sb = New-Object System.Text.StringBuilder
function A([string]$s) { [void]$sb.AppendLine($s) }
function Run([string]$label, [scriptblock]$sb2) {
  A ""
  A "--- $label"
  $global:LASTEXITCODE = 0
  $o = & $sb2 2>&1 | Out-String
  A $o.TrimEnd()
  A "--- exit=$LASTEXITCODE"
}
Set-Location $root
Run "listening ports" { netstat -ano | Select-String -Pattern "LISTENING" | Select-String -Pattern ":8000|:8001|:9100|:55435|:3000" }
Run "catalog migration files" { Get-ChildItem -Recurse -File "$root\maikede-backend\apps\backend\src\migration-scripts" | ForEach-Object { $_.FullName.Replace("$root\","") } }
Run "e2e node_modules present" { Test-Path "$root\maikede-e2e\node_modules\@playwright\test" }
Run "playwright browsers" { Get-ChildItem "$env:LOCALAPPDATA\ms-playwright" -Directory | ForEach-Object { $_.Name } }
Run "deepseek cli" { Get-Command deepseek -ErrorAction SilentlyContinue | Format-List Name,Source }
Run "deepseek paths" { @("C:\Program Files\DeepSeek","$env:LOCALAPPDATA\Programs\DeepSeek Harness","$env:LOCALAPPDATA\DeepSeek") | ForEach-Object { "$_ => $(Test-Path $_)" } }
Run "backend env exists" { Test-Path "$root\maikede-backend\apps\backend\.env" }
[System.IO.File]::WriteAllText($log, $sb.ToString(), (New-Object System.Text.UTF8Encoding($false)))