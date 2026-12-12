import fs from "node:fs"

const envPath = "C:/Users/USER/Desktop/MaikeDe/maikede-storefront/.env.local"
const env = Object.fromEntries(
  fs.readFileSync(envPath, "utf8").split(/\r?\n/).filter((l) => l && !l.startsWith("#")).map((l) => {
    const i = l.indexOf("=")
    return [l.slice(0, i).trim(), l.slice(i + 1).trim()]
  })
)
const key = env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY
const res = await fetch("http://127.0.0.1:9100/store/products?limit=50&fields=id,handle,title,status", {
  headers: { "x-publishable-api-key": key },
})
const body = await res.json()
console.log("STATUS", res.status)
for (const p of body.products ?? []) console.log(p.id, "|", p.handle, "|", p.title)
