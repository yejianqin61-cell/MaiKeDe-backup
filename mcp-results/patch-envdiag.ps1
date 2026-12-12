$src = 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-envdiag.js'
$t = Get-Content -Raw -Encoding utf8 $src
$t = $t.Replace("delete require.cache[cfgPath]`n  const cfg = require(cfgPath)", "`n  const cfg = await import('file:///' + cfgPath.replace(/\\/g, '/'))`n  const cfgVals = cfg.default || cfg")
$t = $t.Replace("((cfg || {}).projectConfig || {}).databaseUrl", "((cfgVals || {}).projectConfig || {}).databaseUrl")
$t = $t.Replace('fs.writeFileSync(out, log.join("\n") + "\n")', 'fs.writeFileSync(out, log.join("\n") + "\n")')
($t -replace '^const fs', 'const fs') | Set-Content -Path $src -Encoding utf8 -NoNewline
# wrap top-level await: convert to async IIFE
$u = Get-Content -Raw -Encoding utf8 $src
if ($u -notmatch 'await \(async') {
  $body = $u -replace '(?s)^(const fs = .*?)try \{', '$1;(async () => { try {'
  $body = $body -replace '(?s)fs\.writeFileSync\(out, log\.join\("\\n"\) \+ "\\n"\)\s*$', 'fs.writeFileSync(out, log.join("\n") + "\n") } catch (e) { fs.writeFileSync(out, "ERR2 " + e.stack) } })()'
  Set-Content -Path $src -Value $body -Encoding utf8 -NoNewline
}
"ok" | Out-File -Encoding utf8 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-envdiag-patch.txt'
