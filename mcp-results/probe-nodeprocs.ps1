$ErrorActionPreference = 'Continue'
$proc = Get-CimInstance Win32_Process -Filter "Name='node.exe'"
$rows = foreach ($p in $proc) {
  $cl = $p.CommandLine
  if ($null -eq $cl) { $cl = '' }
  [pscustomobject]@{ pid = $p.ProcessId; len = $cl.Length; head = $cl.Substring(0, [Math]::Min(140, $cl.Length)) }
}
$rows | Format-Table -AutoSize -Wrap | Out-String -Width 400 | Out-File -Encoding utf8 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-nodeprocs2.txt'
