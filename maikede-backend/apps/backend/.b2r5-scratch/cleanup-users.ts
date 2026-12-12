import type { ExecArgs } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"

export default async function ({ container }: ExecArgs) {
  const users = container.resolve(Modules.USER)
  for (const email of [
    "r5-inquiry-test@example.invalid",
    "r5-inquiry-test2@example.invalid",
    "r5-inquiry-test3@example.invalid",
  ]) {
    const [user] = await users.listUsers({ email })
    if (user) {
      await users.deleteUsers(user.id)
      console.log(`deleted dev test user ${email}`)
    } else {
      console.log(`no active dev test user ${email}`)
    }
  }
}
