$ErrorActionPreference = 'Continue'
$src = 'C:\Users\USER\Desktop\MaikeDe\docs\tasks\phase-b2\evidence\b2r4\check-r4-reviews.mjs'
$t = Get-Content -Raw -Encoding utf8 $src
$old = @'
async function discover(adminToken) {
  const sources = ["/admin/modules", "/admin/registrations", "/admin/_routes"]
  const tried = []
  let body = null, source = null
  for (const p of sources) {
    const r = await http(p, { token: adminToken })
    tried.push({ path: p, status: r.status })
    if (r.status === 200 && r.body) { body = r.body; source = p; break }
  }
  return { source, body, tried }
}
'@
$new = @'
// Medusa authenticates /admin/* with `x-medusa-access-token`, not a bearer token
// (the inquiry harness at evidence/b2r5 logs in but sends the token as a Bearer
// header, which does not unlock /admin routes). Both are sent; whichever the
// build reads is the one that answers 200. No admin credential => 401 stays 401.
async function discover(adminToken) {
  const sources = ["/admin/modules", "/admin/registrations", "/admin/_routes", "/admin/returns"]
  const tried = []
  let body = null, source = null
  for (const p of sources) {
    const headers = adminToken ? { "x-medusa-access-token": adminToken } : {}
    const r = await http(p, { headers })
    tried.push({ path: p, status: r.status })
    if (r.status === 200 && r.body) { body = r.body; source = p; break }
  }
  const keyProbe = await http("/store/inquiries-matrix-xyz", { method: "POST", body: {} })
  return { source, body, tried, keyProbe: { status: keyProbe.status, type: keyProbe.body?.type ?? null } }
}
'@
if ($t.Contains($old)) { $t = $t.Replace($old, $new) } else { "pattern-not-found" | Out-File 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-harness-patch.txt' }
$t = $t.Replace('log(`router list: ${d.source ?? "none"} tried=${JSON.stringify(d.tried)} store routes=${routes.length}`)', 'log(`router list: ${d.source ?? "none"} tried=${JSON.stringify(d.tried)} keyProbe=${JSON.stringify(d.keyProbe)} store routes=${routes.length}`)')
$t = $t.Replace('    routerListSource: d.source,', '    routerListSource: d.source,
    keyProbe: d.keyProbe,')
Set-Content -Path $src -Value $t -Encoding utf8 -NoNewline
$r = & node --check $src 2>&1 | Out-String
"patched exit=$LASTEXITCODE $r" | Out-File -Append -Encoding utf8 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-harness-patch.txt'
