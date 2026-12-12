$ErrorActionPreference = "Continue"
$out = "C:\Users\USER\Desktop\MaikeDe\docs\tasks\phase-b2\evidence\b2xr6"
$base = "http://localhost:9100"
$log = "$out\04e-notifications.txt"
"# checked $(Get-Date -Format o)" | Set-Content -Encoding utf8 $log
$body = '{"email":"b2xr6-recheck@example.invalid","password":"B2xR6-Recheck-2026"}'
try {
  $auth = Invoke-RestMethod -Method Post -Uri "$base/auth/user/emailpass" -ContentType "application/json" -Body $body -TimeoutSec 20
  $tok = $auth.token
  "# token acquired: $([bool]$tok)" | Add-Content -Encoding utf8 $log
  $notes = & curl.exe -s --max-time 20 "$base/admin/notifications?limit=10" -H "Authorization: Bearer $tok"
  "# notifications: $($notes -join ' ')" | Add-Content -Encoding utf8 $log
  foreach ($h2 in @("b2xr6-imp-pub", "b2xr6-imp-draft")) {
    $p = & curl.exe -s --max-time 20 "$base/admin/products?handle=$h2&limit=5" -H "Authorization: Bearer $tok"
    "# product ${h2}: $($p -join ' ')" | Add-Content -Encoding utf8 $log
  }
} catch {
  "# login failed: $($_.Exception.Message)" | Add-Content -Encoding utf8 $log
}
"# done $(Get-Date -Format o)" | Add-Content -Encoding utf8 $log
