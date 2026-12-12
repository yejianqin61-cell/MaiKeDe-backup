$ErrorActionPreference = 'Stop'
$scratch = 'C:\Users\USER\Desktop\MaikeDe\.b2x2-scratch'
$src = Join-Path $scratch 'b2x2-api2.mjs'
$dst = Join-Path $scratch 'b2x2-api3.mjs'
$text = Get-Content -Raw -LiteralPath $src

$oldCleanup = @'
  const stale = await api("/admin/products?handle=b2x2&limit=100")
  const staleProducts = (stale.body?.products ?? []).filter((x) => String(x.handle ?? "").startsWith("b2x2-"))
  for (const s of staleProducts) await api(`/admin/products/${s.id}`, { method: "DELETE" })
  for (const id of Object.values(CAT).length ? [] : []) void id
'@

$newCleanup = @'
  // list every product page and match the b2x2- prefix: ?handle= only matches exact handles
  const staleProducts = []
  for (let offset = 0; offset < 1000; offset += 100) {
    const page = await api(`/admin/products?limit=100&offset=${offset}`)
    const rows = page.body?.products ?? []
    staleProducts.push(...rows.filter((x) => String(x.handle ?? "").startsWith("b2x2-")))
    if (rows.length < 100) break
  }
  for (const s of staleProducts) await api(`/admin/products/${s.id}`, { method: "DELETE" })
  let leftover = 0
  for (let offset = 0; offset < 1000; offset += 100) {
    const page = await api(`/admin/products?limit=100&offset=${offset}`)
    const rows = page.body?.products ?? []
    leftover += rows.filter((x) => String(x.handle ?? "").startsWith("b2x2-")).length
    if (rows.length < 100) break
  }
  log("P1 cleanup leaves no b2x2- product behind", leftover === 0, "0 products", `${leftover} products`)
'@

if (-not $text.Contains($oldCleanup)) { throw 'cleanup block not found' }
$text = $text.Replace($oldCleanup, $newCleanup)

$oldRow = @'
  const row = (handle, status, meta) =>
    `${handle},B2X2 import ${handle},${status},${catId.strict},"${meta}",${handle} M,${handle.toUpperCase()}-M,Size,M,10\n`
'@

$newRow = @'
  // Product Metadata must be a valid JSON string in the cell: escape the quotes, never send a bare ""
  const csvCell = (v) => `"${String(v).replace(/"/g, '""')}"`
  const row = (handle, status, meta) =>
    `${handle},B2X2 import ${handle},${status},${catId.strict},${csvCell(meta)},${handle} M,${handle.toUpperCase()}-M,Size,M,10\n`
'@

if (-not $text.Contains($oldRow)) { throw 'row block not found' }
$text = $text.Replace($oldRow, $newRow)

$text = $text.Replace('row(p("import-pub"), "published", ''""'')', 'row(p("import-pub"), "published", JSON.stringify({}))')
$text = $text.Replace('row(p("import-draft"), "draft", ''""'')', 'row(p("import-draft"), "draft", JSON.stringify({}))')

$text = $text.Replace('Corrected run.', 'Corrected run 3: prefix cleanup + JSON metadata in the import CSV.')

Set-Content -LiteralPath $dst -Value $text -Encoding utf8
"patched: $dst"
Select-String -LiteralPath $dst -Pattern 'P1 cleanup|const csvCell|JSON.stringify\(\{\}\)' | ForEach-Object { "$($_.LineNumber): $($_.Line.Trim())" }
