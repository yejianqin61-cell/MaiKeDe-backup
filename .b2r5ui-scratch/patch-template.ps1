$ErrorActionPreference = "Stop"
$p = 'C:\Users\USER\Desktop\MaikeDe\maikede-storefront\src\modules\products\templates\index.tsx'
$c = [System.IO.File]::ReadAllText($p)

$importAnchor = 'import ProductTabs from "@modules/products/components/product-tabs"'
if ($c -notlike '*product-inquiry*') {
  $c = $c.Replace($importAnchor, $importAnchor + "`r`n" + 'import ProductInquiry from "@modules/products/components/product-inquiry"')
}

$sectionAnchor = '      <div' + "`r`n" + '        className="content-container my-16 small:my-32"'
$lines = @(
  '      <div',
  '        className="content-container py-16 small:py-24"',
  '        data-testid="product-inquiry-section"',
  '      >',
  '        <ProductInquiry product={product} />',
  '      </div>',
  ''
)
$block = ($lines -join "`r`n")
if ($c.Contains($sectionAnchor)) {
  $c = $c.Replace($sectionAnchor, $block + $sectionAnchor)
} else {
  throw "section anchor not found"
}

[System.IO.File]::WriteAllText($p, $c, (New-Object System.Text.UTF8Encoding($false)))
Write-Output "patched"
