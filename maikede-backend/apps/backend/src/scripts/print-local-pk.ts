import type { MedusaContainer } from "@medusajs/framework"
import { Modules } from "@medusajs/framework/utils"

// Prints the local development publishable key (pk_...) so a local probe can
// call the Store API. Publishable keys are not secrets (they ship to browsers).
export default async function print_local_pk({ container }: { container: MedusaContainer }) {
  const apiKey = container.resolve(Modules.API_KEY) as any
  const keys = await apiKey.listApiKeys({ type: "publishable" })
  if (!keys.length) {
    const created = await apiKey.createApiKeys({ title: "R-4 local probe", type: "publishable" })
    console.log(`PK_CREATED=${created.token}`)
    return
  }
  const revoked = keys.filter((k: any) => k.revoked_at)
  const live = keys.filter((k: any) => !k.revoked_at)
  console.log(`PK_COUNT=${keys.length} live=${live.length} revoked=${revoked.length}`)
  for (const k of live) console.log(`PK=${k.token} title=${k.title}`)
}
