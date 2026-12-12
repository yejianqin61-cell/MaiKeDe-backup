import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20261212164500 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`create table if not exists "after_sales_request" ("id" text not null, "order_id" text not null, "customer_id" text not null, "business_key" text not null, "kind" text check ("kind" in ('refund_only', 'return_refund', 'exchange_rebook')) not null, "reason_code" text check ("reason_code" in ('damaged', 'wrong_item', 'quality_issue', 'size_mismatch', 'other')) not null, "reason_note" text null, "items" jsonb not null, "requested_amount_minor" text not null, "currency_code" text check ("currency_code" in ('usd', 'eur')) not null, "status" text check ("status" in ('requested', 'approved', 'received_restocked', 'completed', 'rejected')) not null default 'requested', "restocked_at" timestamptz null, "refund_intent_id" text null, "replacement_order_id" text null, "operator_note" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "after_sales_request_pkey" primary key ("id"));`)
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_after_sales_order_business_key_unique" ON "after_sales_request" ("order_id", "business_key");`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_after_sales_order_id" ON "after_sales_request" ("order_id");`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_after_sales_deleted_at" ON "after_sales_request" ("deleted_at") WHERE deleted_at IS NULL;`)
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "after_sales_request" cascade;`)
  }
}
