const { loadEnv } = require("@medusajs/framework/utils")
const { Pool } = require("pg")

loadEnv("development", process.cwd())
const pool = new Pool({ connectionString: process.env.DATABASE_URL })
async function main() {
  const { rows } = await pool.query(
    'select id, status, product_id, customer_name, email, quantity, requirements, quote_amount, quote_currency, quote_note, length(access_key_hash) as hash_length from inquiry where email = $1 and requirements = $2',
    ["r5@example.invalid", "R5 test quotation"]
  )
  console.log(JSON.stringify({ database_rows: rows }))
  const deleted = await pool.query(
    "delete from inquiry where email = $1 and requirements = $2",
    ["r5@example.invalid", "R5 test quotation"]
  )
  const remaining = await pool.query("select count(*)::int as count from inquiry where email = $1 and requirements = $2", ["r5@example.invalid", "R5 test quotation"])
  console.log(JSON.stringify({ cleaned_rows: deleted.rowCount, remaining: remaining.rows[0].count }))
  const users = await pool.query("select count(*)::int as count from \"user\" where email like 'r5-inquiry-test%@example.invalid' and deleted_at is null")
  console.log(JSON.stringify({ active_test_admin_users: users.rows[0].count }))
}

main().catch((error) => { console.error(error.message); process.exitCode = 1 }).finally(() => pool.end())
