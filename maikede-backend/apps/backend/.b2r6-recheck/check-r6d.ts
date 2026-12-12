import fs from "node:fs"
import type { MedusaContainer } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

export default async function b2xr6d({ container }: { container: MedusaContainer }) {
  const pg = container.resolve(ContainerRegistrationKeys.PG_CONNECTION) as any
  const tid = process.env.B2X_TID || ""
  const out: Record<string, unknown> = { tid }
  const rows = await pg("workflow_execution").select("id", "workflow_id", "transaction_id", "state", "execution", "created_at", "updated_at").where({ transaction_id: tid })
  const first = (rows as Record<string, any>[])[0]
  out.state = first?.state
  out.workflow_id = first?.workflow_id
  if (first) {
    const exec = first.execution ?? {}
    const errors: string[] = []
    const walk = (node: any, path: string) => {
      if (!node || typeof node !== "object") return
      if (typeof node.error === "string" || typeof node.error === "object") {
        const text = typeof node.error === "string" ? node.error : JSON.stringify(node.error)
        if (text && text !== "null") errors.push(`${path}: ${text.slice(0, 600)}`)
      }
      for (const [k, v] of Object.entries(node)) {
        if (k === "error") continue
        if (v && typeof v === "object") walk(v, `${path}.${k}`)
      }
    }
    walk(exec, "execution")
    out.errors = errors
    out.executionKeys = Object.keys(exec)
  }
  const path = process.env.B2R6X_OUT4
  const json = JSON.stringify(out, null, 2)
  if (path) fs.writeFileSync(path, json, "utf8")
  console.info("R6D " + json.slice(0, 5000))
}
