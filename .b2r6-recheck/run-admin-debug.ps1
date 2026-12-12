$ErrorActionPreference = "Continue"
$out = "C:\Users\USER\Desktop\MaikeDe\docs\tasks\phase-b2\evidence\b2xr6"
$log = "$out\09b-admin-save-body.txt"
"# node admin-save-debug.mjs" | Set-Content -Encoding utf8 $log
$o = & node "C:\Users\USER\Desktop\MaikeDe\.b2r6-recheck\admin-save-debug.mjs" 2>&1
$o | ForEach-Object { $_ } | Add-Content -Encoding utf8 $log
"# exit: $LASTEXITCODE" | Add-Content -Encoding utf8 $log
