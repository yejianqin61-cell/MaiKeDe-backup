$base = 'C:\Users\USER\Desktop\MaikeDe'
$res = "$base\mcp-results"
$lines = New-Object System.Collections.Generic.List[string]
foreach ($f in @('r4-fresh.txt','r4-server.pid','r4-db-create.log','r4-server-err.log')) {
  $p = Join-Path $res $f
  $lines.Add("exists[$f]=" + (Test-Path $p))
}
Get-Process -Name node -ErrorAction SilentlyContinue | Select-Object Id, StartTime | ForEach-Object { $lines.Add("node pid=$($_.Id) start=$($_.StartTime)") }
$ps = Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Select-Object ProcessId, CommandLine
foreach ($x in $ps) { $lines.Add("cmd=$($x.ProcessId) :: " + ($x.CommandLine -replace '\s+', ' ').Substring(0, [Math]::Min(160, ($x.CommandLine -replace '\s+', ' ').Length))) }
($lines -join "`r`n") | Set-Content -Encoding utf8 "$res\r4-proc.txt"
