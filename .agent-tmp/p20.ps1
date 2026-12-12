$out = 'C:\Users\USER\Desktop\MaikeDe\.agent-tmp\p20.txt'
Set-Content -Path $out -Value ('=== started ' + (Get-Date -Format o)) -Encoding utf8
$urls = @{ '9100' = 'http://localhost:9100/health'; '8000' = 'http://localhost:8000/'; '8001' = 'http://localhost:8001/' }
foreach ($k in @('9100','8000','8001')) {
  $u = $urls[$k]
  try { $r = Invoke-WebRequest -Uri $u -UseBasicParsing -TimeoutSec 12; "$k status=$($r.StatusCode) len=$($r.Content.Length)" | Add-Content $out -Encoding utf8 } catch { "$k ERR: $($_.Exception.Message)" | Add-Content $out -Encoding utf8 }
}
'--- backend tail ---' | Add-Content $out -Encoding utf8
if (Test-Path 'C:\Users\USER\Desktop\MaikeDe\.agent-tmp\backend.log') { Get-Content 'C:\Users\USER\Desktop\MaikeDe\.agent-tmp\backend.log' -Tail 25 | Add-Content $out -Encoding utf8 }
'--- storefront tail ---' | Add-Content $out -Encoding utf8
if (Test-Path 'C:\Users\USER\Desktop\MaikeDe\.agent-tmp\storefront.log') { Get-Content 'C:\Users\USER\Desktop\MaikeDe\.agent-tmp\storefront.log' -Tail 25 | Add-Content $out -Encoding utf8 }
'--- done ---' | Add-Content $out -Encoding utf8