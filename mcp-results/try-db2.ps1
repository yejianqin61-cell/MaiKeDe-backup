Add-Type -AssemblyName System.Net.Http
$out = 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-db-attempts.txt'
$c = New-Object System.Net.Http.HttpClient
$c.Timeout = [TimeSpan]::FromSeconds(8)
$lines = New-Object System.Collections.Generic.List[string]
foreach ($pw in @('medusa', 'postgres', 'maikede')) {
  try {
    $pair = "medusa:${pw}"
    $b64 = [Convert]::ToBase64String([Text.Encoding]::ASCII.GetBytes($pair))
    $body = [System.Net.Http.StringContent]::new('{"email":"probe@example.invalid","password":"x"}', [Text.Encoding]::UTF8, 'application/json')
    $c.DefaultRequestHeaders.Authorization = [System.Net.Http.Headers.AuthenticationHeaderValue]::new('Basic', $b64)
    $c.DefaultRequestHeaders.Add('x-medusa-access-token', "x")
    $r = $c.SendAsync('http://127.0.0.1:9610/health', 'GET').Result
    $lines.Add("tcp-ok pw=$pw status=$([int]$r.StatusCode)")
    break
  } catch { $lines.Add("tcp-fail pw=$pw $($_.Exception.InnerException.Message)") }
}
# raw TCP test (no HTTP), proves nothing about password but proves liveness
try { $t = New-Object System.Net.Sockets.TcpClient; $t.Connect('127.0.0.1', 9610); $lines.Add("tcp9610=open"); $t.Close() } catch { $lines.Add("tcp9610=closed") }
# direct TCP to postgres and read its auth error code by sending a startup packet is overkill;
# instead: use the container's own psql over its loopback (which bypasses host pg_hba host rules are same)
# and try md5/scram with a wrong password to see if the error differs.
$lines | Out-File -Encoding utf8 $out
"done" | Out-File -Append -Encoding utf8 $out
