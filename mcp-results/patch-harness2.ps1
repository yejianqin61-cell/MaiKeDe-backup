$src = 'C:\Users\USER\Desktop\MaikeDe\docs\tasks\phase-b2\evidence\b2r4\check-r4-reviews.mjs'
$t = Get-Content -Raw -Encoding utf8 $src
$oldA = 'async function http(path, { method = "GET", token, headers = {}, body } = {}) {'
$newA = 'async function http(path, { method = "GET", token, adminToken, headers = {}, body } = {}) {'
$oldB = '  if (token) h.authorization = `Bearer ${token}`'
$newB = "  if (token) h.authorization = `Bearer \${token}`" + "`n" + "  if (adminToken) h[\"x-medusa-access-token\"] = adminToken"
$n1 = 0; $n2 = 0
if ($t.Contains($oldA)) { $t = $t.Replace($oldA, $newA); $n1 = 1 }
if ($t.Contains($oldB)) { $t = $t.Replace($oldB, $newB); $n2 = 1 }
# use adminToken for the probe & discovery calls
$t = $t.Replace('const r = await http(p, { method: "POST", body: bodiesOf(create, values) })', 'const r = await http(p, { method: "POST", adminToken: state.admin, body: bodiesOf(create, values) })')
$t = $t.Replace('const headers = adminToken ? { "x-medusa-access-token": adminToken } : {}', 'const headers = {}')
$t = $t.Replace('const r = await http(p, { headers })', 'const r = await http(p, { adminToken })')
# admin-created review then public visibility (extra B2 evidence)
$anchor = '    if (spec.read?.path) {'
$extra = @'
    if (state.admin) {
      const adminBodies = bodiesOf({ ...create, body: { ...(spec.admin_create?.body ?? create.body), product_id: values.product_id } }, values)
      const adminPath = spec.admin_create?.path || create.path.replace("/store/", "/admin/")
      const a = await http(adminPath, { method: "POST", adminToken: state.admin, body: adminBodies })
      check("管理端创建评价（后台录入路径）", a.status >= 200 && a.status < 300 ? "PASS" : "FAIL", `HTTP ${a.status} ${a.text.slice(0, 200)}`)
    } else untested("管理端创建评价（后台录入路径）", "no admin session")
'@
$t = $t.Replace($anchor, $extra + "`n" + $anchor)
Set-Content -Path $src -Value $t -Encoding utf8 -NoNewline
$r = & node --check $src 2>&1 | Out-String
"n1=$n1 n2=$n2 exit=$LASTEXITCODE $r" | Out-File -Encoding utf8 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-harness-patch2.txt'
