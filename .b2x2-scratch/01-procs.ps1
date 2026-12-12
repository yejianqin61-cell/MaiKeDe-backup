$ErrorActionPreference = "Continue"
$out = "C:\Users\USER\Desktop\MaikeDe\.b2x2-scratch\01-procs.txt"
"" | Out-File -Encoding utf8 $out
"== server pids start times ==" | Out-File -Append -Encoding utf8 $out
Get-Process -Id 25920,11820 -ErrorAction SilentlyContinue | Select-Object Id,StartTime,ProcessName |
  Format-Table -AutoSize | Out-File -Append -Encoding utf8 $out
"now: $(Get-Date -Format o)" | Out-File -Append -Encoding utf8 $out
"== commit time ==" | Out-File -Append -Encoding utf8 $out
Push-Location C:\Users\USER\Desktop\MaikeDe
git show -s --format="%h %cI %s" c743b22 2>&1 | Out-File -Append -Encoding utf8 $out
"== listening 9100 owner cmdline ==" | Out-File -Append -Encoding utf8 $out
(Get-CimInstance Win32_Process -Filter "ProcessId=25920").CommandLine | Out-File -Append -Encoding utf8 $out
"== dist build mtime ==" | Out-File -Append -Encoding utf8 $out
if (Test-Path .\maikede-backend\apps\backend\.medusa\server) { (Get-Item .\maikede-backend\apps\backend\.medusa\server).LastWriteTime.ToString("o") | Out-File -Append -Encoding utf8 $out }
"== gate file mtime ==" | Out-File -Append -Encoding utf8 $out
(Get-Item .\maikede-backend\apps\backend\src\lib\certification-gate.ts).LastWriteTime.ToString("o") | Out-File -Append -Encoding utf8 $out
Pop-Location
