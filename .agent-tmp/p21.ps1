$out = 'C:\Users\USER\Desktop\MaikeDe\.agent-tmp\p21.txt'
Set-Content -Path $out -Value ('=== started ' + (Get-Date -Format o)) -Encoding utf8
$ok = $false
for ($i = 0; $i -lt 40; $i++) {
  try { $r = Invoke-WebRequest -Uri 'http://localhost:9100/health' -UseBasicParsing -TimeoutSec 5; if ($r.StatusCode -eq 200) { "health OK after $i tries: $($r.Content)" | Add-Content $out -Encoding utf8; $ok = $true; break } } catch { }
  Start-Sleep -Seconds 3
}
if (-not $ok) { 'health still failing' | Add-Content $out -Encoding utf8 }
'--- backend tail ---' | Add-Content $out -Encoding utf8
Get-Content 'C:\Users\USER\Desktop\MaikeDe\.agent-tmp\backend.log' -Tail 15 | Add-Content $out -Encoding utf8
'--- storefront root ---' | Add-Content $out -Encoding utf8
try { $r = Invoke-WebRequest -Uri 'http://localhost:8000/us' -UseBasicParsing -TimeoutSec 90; "us status=$($r.StatusCode) len=$($r.Content.Length)" | Add-Content $out -Encoding utf8 } catch { "us ERR: $($_.Exception.Message)" | Add-Content $out -Encoding utf8 }
'--- done ---' | Add-Content $out -Encoding utf8