$ErrorActionPreference = 'Continue'
$repo = 'C:\Users\USER\Desktop\MaikeDe'
$out = "$repo\.b2x2-scratch\35-amend2.txt"
Copy-Item "$repo\.b2x2-scratch\15-create-debug.txt" "$repo\docs\tasks\phase-b2\evidence\b2r6r\06-a-group-exact-error.txt" -Force
& node "$repo\.b2x2-scratch\patch-doc3.mjs" *>&1 | Out-File -Encoding utf8 $out
Set-Location $repo
& git add -- 'docs/tasks/phase-b2/evidence/b2r6r/06-a-group-exact-error.txt' 'docs/tasks/phase-b2/r6-recheck-2026-12-01.md' 2>&1 | Out-File -Append -Encoding utf8 $out
& git -c user.name='Ye Jianqin' -c user.email='yejianqin61@gmail.com' commit --amend --no-edit 2>&1 | Out-File -Append -Encoding utf8 $out
"amend exit=$LASTEXITCODE" | Out-File -Append -Encoding utf8 $out
& git log -1 --format='%h %an <%ae>%n%s' | Out-File -Append -Encoding utf8 $out
& git show --stat --oneline HEAD | Select-Object -First 22 | Out-File -Append -Encoding utf8 $out
"## status" | Out-File -Append -Encoding utf8 $out
& git status --porcelain | Out-File -Append -Encoding utf8 $out
"## secret scan" | Out-File -Append -Encoding utf8 $out
& git grep -n -I 'B2x2Recheck\|E2eAdmin2026' HEAD | Out-File -Append -Encoding utf8 $out
"grep exit=$LASTEXITCODE" | Out-File -Append -Encoding utf8 $out
