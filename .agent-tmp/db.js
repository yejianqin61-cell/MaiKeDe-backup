const fs = require("fs");
const path = require("path");
const root = "C:\\Users\\USER\\Desktop\\MaikeDe";
const be = path.join(root, "maikede-backend");
let pgPath;
for (const cand of [
  path.join(root, "maikede-backend", "node_modules", "pg"),
  path.join(root, "maikede-backend", "apps", "backend", "node_modules", "pg"),
  path.join(root, "maikede-e2e", "node_modules", "pg"),
]) {
  if (fs.existsSync(cand)) { pgPath = cand; break; }
}
if (!pgPath) { console.log("no pg module found"); process.exit(1); }
const envPath = path.join(be, "apps", "backend", ".env");
let env = fs.readFileSync(envPath, "utf8");
let dbUrl = (env.match(/^DATABASE_URL=(.*)$/m) || [])[1].trim().replace(/^["']|["']$/g, "");
const { Client } = require(pgPath);
(async () => {
  const c = new Client({ connectionString: dbUrl });
  await c.connect();
  const q = async (label, sql) => {
    const r = await c.query(sql);
    console.log("\n=== " + label);
    console.log(JSON.stringify(r.rows, null, 2));
  };
  await q("product", "select id, handle, title, description, metadata, status from product where handle in ('maikede-catalog-sample','maikede-test-product')");
  await q("categories", "select id, name, handle, parent_category_id, is_active from product_category order by created_at");
  await q("product_category_product", "select pc.name, p.handle from product_category_product_link l join product_category pc on pc.id=l.product_category_id join product p on p.id=l.product_id");
  await q("variants", "select p.handle, v.id, v.title, v.sku from product_variant v join product p on p.id=v.product_id where p.handle='maikede-catalog-sample' order by v.title");
  await q("prices", "select v.sku, pr.currency_code, pr.amount from price pr join price_set ps on ps.id=pr.price_set_id join product_variant_price_set pv on pv.price_set_id=ps.id join product_variant v on v.id=pv.variant_id where v.sku like 'MKD-CAT-%' order by v.sku, pr.currency_code");
  await q("api keys", "select id, title, type, token, revoked_at from api_key where type='publishable'");
  await q("regions", "select id, name, currency_code from region order by name");
  await q("stores", "select id, name, default_sales_channel_id from store");
  await q("inventory", "select i.sku, il.location_id, il.stocked_quantity, il.reserved_quantity from inventory_item i join inventory_level il on il.inventory_item_id=i.id where i.sku like 'MKD-CAT-%'");
  await c.end();
  console.log("\npg module: " + pgPath);
})().catch(e => { console.error("ERR", e.message); process.exit(1); });