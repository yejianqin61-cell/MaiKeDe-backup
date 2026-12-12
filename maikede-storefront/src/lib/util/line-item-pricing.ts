type LineItemAmounts = {
  total?: number
  original_total?: number
  quantity: number
}

function validAmount(value: number | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : null
}

export function getLineItemPrices(item: LineItemAmounts) {
  const total = validAmount(item.total)
  const originalTotal = validAmount(item.original_total)
  const hasQuantity = Number.isSafeInteger(item.quantity) && item.quantity > 0
  const hasReducedPrice = total !== null && originalTotal !== null && total < originalTotal

  return {
    total,
    originalTotal,
    unitTotal: total !== null && hasQuantity ? total / item.quantity : null,
    originalUnitTotal: originalTotal !== null && hasQuantity
      ? originalTotal / item.quantity
      : null,
    hasReducedPrice,
    discountPercentage: hasReducedPrice && originalTotal > 0
      ? Math.round(((originalTotal - total) / originalTotal) * 100)
      : 0,
  }
}
