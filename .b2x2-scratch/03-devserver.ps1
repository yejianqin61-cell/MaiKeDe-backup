$ErrorActionPreference = "Continue"
Set-Location "C:\Users\USER\Desktop\MaikeDe\maikede-backend\apps\backend"
$scratch = "C:\Users\USER\Desktop\MaikeDe\.b2x2-scratch"
$out = "$scratch\03-devserver.txt"
$log = "$scratch\03-devserver.log"
"# command: npx medusa develop --port 9300 --no-types (own process, watched build, HEAD c743b22)" | Out-File -Encoding utf8 $out
"# started: $((Get-Date).ToString('o'))" | Out-File -Append -Encoding utf8 $out
$serverOut = "$scratch\03-server-stdout.log"
"# build artifact before start: $(if (Test-Path .medusa\server\src\lib\certification-gate.js) { (Get-Item .medusa\server\src\lib\certification-gate.js).LastWriteTime.ToString('o') } else { 'absent' })" | Out-File -Append -Encoding utf8 $out
$p = Start-Process -FilePath "cmd.exe" -ArgumentList "/c npx medusa develop --port 9300 --no-types > `"$serverOut`" 2>&1" -WindowStyle Hidden -PassThru
"# launcher pid: $($p.Id)" | Out-File -Append -Encoding utf8 $out
$ok = $false
for ($i = 0; $i -lt 120; $i++) {
  Start-Sleep -Seconds 3
  try { $r = Invoke-WebRequest -Uri "http://127.0.0.1:9300/health" -TimeoutSec 3 -UseBasicParsing; if ($r.StatusCode -eq 200) { $ok = $true; "# health 200 after $((($i+1)*3)) s" | Out-File -Append -Encoding utf8 $out; break } } catch {}
}
if (-not $ok) { "# health never came up" | Out-File -Append -Encoding utf8 $out }
"# build artifact after start: $(if (Test-Path .medusa\server\src\lib\certification-gate.js) { (Get-Item .medusa\server\src\lib\certification-gate.js).LastWriteTime.ToString('o') } else { 'absent' })" | Out-File -Append -Encoding utf8 $out
$gateJs = ".medusa\server\src\lib\certification-gate.js"
if (Test-Path $gateJs) {
  $txt = Get-Content $gateJs -Raw
  "# matches.some(require_file) present in build: $($txt -match 'matches\.some')" | Out-File -Append -Encoding utf8 $out
  "# whole-group some() pattern: $($txt -match '\.map\(\(r\) => r\.require_file\)\)\?\.some|require_file\)\)\.some')" | Out-File -Append -Encoding utf8 $out
}
"# stdout tail" | Out-File -Append -Encoding utf8 $out
Get-Content $serverOut -Tail 25 -ErrorAction SilentlyContinue | Out-File -Append -Encoding utf8 $out
