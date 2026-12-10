import type { HttpTypes } from "@medusajs/types"

type ShippingOption = Pick<HttpTypes.StoreCartShippingOption, "id" | "price_type" | "amount" | "insufficient_inventory">
type Quote = { id: string; amount: number } | null

function isAmount(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
}

export function getShippingOptionAmount(option: ShippingOption, prices: Record<string, number>): number | null {
  const amount = option.price_type === "flat" ? option.amount : prices[option.id]
  return isAmount(amount) ? amount : null
}

export function isShippingOptionAvailable(option: ShippingOption, prices: Record<string, number>, loading: boolean): boolean {
  return !option.insufficient_inventory &&
    !(loading && option.price_type === "calculated") &&
    getShippingOptionAmount(option, prices) !== null
}

export async function loadShippingPrices(
  options: ShippingOption[],
  cartId: string,
  calculate: (id: string, cartId: string) => Promise<Quote>
): Promise<Record<string, number>> {
  const pending = options.filter((option) => option.price_type === "calculated")
  const prices: Record<string, number> = Object.create(null)
  let next = 0
  await Promise.all(Array.from({ length: Math.min(4, pending.length) }, async () => {
    while (next < pending.length) {
      const option = pending[next++]
      try {
        const quote = await calculate(option.id, cartId)
        if (quote?.id === option.id && isAmount(quote.amount)) {
          prices[option.id] = quote.amount
        }
      } catch {
        continue
      }
    }
  }))
  return prices
}
