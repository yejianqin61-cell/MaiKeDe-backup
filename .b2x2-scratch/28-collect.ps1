$ErrorActionPreference = 'Continue'
$repo = 'C:\Users\USER\Desktop\MaikeDe'
$dest = "$repo\docs\tasks\phase-b2\evidence\b2r6r"
New-Item -ItemType Directory -Force -Path $dest | Out-Null
New-Item -ItemType Directory -Force -Path "$dest\scripts" | Out-Null
$src = "$repo\.b2x2-scratch"
Copy-Item "$src\b2x2-api2.mjs" "$dest\scripts\b2x2-api2.mjs" -Force
Copy-Item "$src\12-run-api2.txt" "$dest\scripts\b2x2-api2-run.txt" -Force
Copy-Item "$src\13-api2-run.json" "$dest\scripts\b2x2-api2-run.json" -Force
Copy-Item "$repo\maikede-backend\apps\backend\.b2x2-scratch\db-probe.ts" "$dest\scripts\db-probe.ts" -Force
Copy-Item "$repo\maikede-backend\apps\backend\.b2x2-scratch\cleanup.ts" "$dest\scripts\cleanup.ts" -Force
Copy-Item "$src\20-ports.txt" "$dest\00-ports.txt" -Force
Copy-Item "$src\22-verify.txt" "$dest\01-test-harness-check.txt" -Force
Copy-Item "$src\23-run-api3.txt" "$dest\02-admin-api-recheck.txt" -Force
Copy-Item "$src\24-api3-run.json" "$dest\02-admin-api-recheck.json" -Force
Copy-Item "$src\25-db-after.txt" "$dest\03-db-after.txt" -Force
Copy-Item "$src\25-db-after.json" "$dest\03-db-after.json" -Force
Copy-Item "$src\26-cleanup.txt" "$dest\04-cleanup-and-ports.txt" -Force
Copy-Item "$src\27-db-cleanup.txt" "$dest\04-db-cleanup-log.txt" -Force
Get-ChildItem -Recurse -File $dest | ForEach-Object { "{0} {1}" -f $_.Length, $_.FullName.Substring($dest.Length + 1) }
