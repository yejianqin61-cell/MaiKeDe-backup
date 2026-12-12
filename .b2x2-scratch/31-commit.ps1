$ErrorActionPreference = 'Continue'
$repo = 'C:\Users\USER\Desktop\MaikeDe'
$out = "$repo\.b2x2-scratch\31-commit.txt"
"# started: $((Get-Date).ToString('o'))" | Out-File -Encoding utf8 $out
Set-Location $repo
"HEAD before: $(git rev-parse --short HEAD)" | Out-File -Append -Encoding utf8 $out
"branch: $(git rev-parse --abbrev-ref HEAD)" | Out-File -Append -Encoding utf8 $out
"## status before" | Out-File -Append -Encoding utf8 $out
& git status --porcelain | Out-File -Append -Encoding utf8 $out

& git add -- 'docs/tasks/phase-b2/evidence/b2r6r' 'docs/tasks/phase-b2/r6-recheck-2026-12-01.md' 'docs/tasks/phase-b2/certification-publish-gate.md' 2>&1 | Out-File -Append -Encoding utf8 $out
"git add exit=$LASTEXITCODE" | Out-File -Append -Encoding utf8 $out
"## staged" | Out-File -Append -Encoding utf8 $out
& git diff --cached --name-status | Out-File -Append -Encoding utf8 $out
"## staged contains password?" | Out-File -Append -Encoding utf8 $out
& git diff --cached | Select-String -Pattern 'E2eAdmin2026|B2x2Recheck!2026' | Out-File -Append -Encoding utf8 $out
"secret grep exit=$LASTEXITCODE" | Out-File -Append -Encoding utf8 $out

$msg = @'
docs(phase-b2): record R-6 recheck with import metadata format evidence

- Capture the exact A-group refusal: 400 invalid_data "Product with handle: b2x2-ce-no-file, already exists."
  The harness cleanup used ?handle=b2x2 (exact match), so 7 leftover samples survived and every
  create collided; the 404s in B1/C3-C5/D6 were only the missing id from that first failure.
- Fix the harness: page through /admin/products and match the b2x2- prefix, verify 0 remain (P1).
- Fix the native import CSV: Product Metadata must be a valid JSON string. A cell written as """" was
  rejected with "Expected a valid JSON string"; {} plus CSV quote escaping makes E1-E4 pass.
- Independent recheck at c743b22: 28/28 checks pass, failed 0, exit 0 (54 s), DB cross-check included.
- Samples removed afterwards (0 b2x2 products / 0 B2X2 categories); no backend source changed.
'@
$msgPath = "$env:TEMP\b2r6r-commit-msg.txt"
$utf8 = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($msgPath, $msg, $utf8)
& git -c user.name='Ye Jianqin' -c user.email='yejianqin61@gmail.com' commit -F $msgPath 2>&1 | Out-File -Append -Encoding utf8 $out
"commit exit=$LASTEXITCODE" | Out-File -Append -Encoding utf8 $out
"## HEAD after" | Out-File -Append -Encoding utf8 $out
& git log -1 --format='%h %an <%ae>%n%s' | Out-File -Append -Encoding utf8 $out
"## status after" | Out-File -Append -Encoding utf8 $out
& git status --porcelain | Out-File -Append -Encoding utf8 $out
"# finished: $((Get-Date).ToString('o'))" | Out-File -Append -Encoding utf8 $out
