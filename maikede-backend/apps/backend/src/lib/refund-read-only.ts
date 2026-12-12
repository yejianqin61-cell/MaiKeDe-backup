import { AsyncLocalStorage } from "node:async_hooks"

export const refundReadOnly = new AsyncLocalStorage<{ intent_id: string; refund_id: string }>()
