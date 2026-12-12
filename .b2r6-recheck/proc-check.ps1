$ErrorActionPreference = "Continue"
$out = "C:\Users\USER\Desktop\MaikeDe\docs\tasks\phase-b2\evidence\b2xr6"
$procs = Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like "*import-probe*" -or $_.CommandLine -like "*make-import*" -or $_.CommandLine -like "*b2r6-recheck*" }
$lines = foreach ($p in $procs) { "$($p.ProcessId) $($p.Name) $([System.Environment]::NewLine)  $($p.CommandLine)" }
"checked $(Get-Date -Format o)" | Set-Content -Encoding utf8 "$out\04d-procs.txt"
$lines | Add-Content -Encoding utf8 "$out\04d-procs.txt"
