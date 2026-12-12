$ErrorActionPreference = 'Continue'
$base = 'C:\Users\USER\Desktop\MaikeDe'
$out = "$base\mcp-results\r4-amend.txt"
$body = @'
R-4 (reviews and Q&A) has no module, route or storefront surface at this
HEAD, so every acceptance item is recorded as untested with evidence rather
than as a pass.

- r4-reviews-acceptance-plan.md: acceptance table A1-A13, identity rules,
  reproduction steps, per-item assertion map, blockers
- evidence/b2r4/check-r4-reviews.mjs: discover / frozen harness; passwords
  never come from the environment (token file or fill_login only)
- evidence/b2r4/r4-reachable.mjs + r4-contract.json: read-only route probe
  used to prove the method distinguishes mounted from missing routes
- evidence/b2r4/r4-discover-output.txt: 0 R-4 candidates on a real backend
  (medusa develop, port 9610, isolated db medusa_r4_acceptance)
- evidence/b2r4/r4-reachable-output.txt: 3/3 known routes mounted
'@
$full = "test(phase-b2): record R-4 acceptance run with evidence, all items untested`n`n" + $body
[System.IO.File]::WriteAllText("$base\mcp-results\r4-msg2.txt", $full, (New-Object System.Text.UTF8Encoding($false)))
Set-Location $base
git -C $base commit --amend -q -F "$base\mcp-results\r4-msg2.txt" *> $out
"amend-exit=$LASTEXITCODE" | Add-Content $out
git -C $base log --oneline -3 *>> $out
