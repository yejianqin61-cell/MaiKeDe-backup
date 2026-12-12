import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261210131953 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "refund_intent" drop constraint if exists "refund_intent_external_refund_id_unique";`);
    this.addSql(`alter table if exists "refund_intent" drop constraint if exists "refund_intent_payment_id_business_key_unique";`);
    this.addSql(`alter table if exists "refund_budget" drop constraint if exists "refund_budget_environment_capture_id_unique";`);
    this.addSql(`alter table if exists "refund_budget" drop constraint if exists "refund_budget_payment_id_unique";`);
    this.addSql(`create table if not exists "refund_budget" ("id" text not null, "payment_id" text not null, "capture_id" text not null, "currency_code" text check ("currency_code" in ('usd', 'eur')) not null, "environment" text check ("environment" in ('sandbox', 'live')) not null, "captured_minor" text not null, "settled_minor" text not null default '0', "active_intent_id" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "refund_budget_pkey" primary key ("id"), constraint refund_budget_captured_minor_format check (captured_minor ~ '^[1-9][0-9]{0,17}\$'), constraint refund_budget_settled_minor_format check (settled_minor ~ '^(0|[1-9][0-9]{0,17})\$'), constraint refund_budget_settled_within_capture check (settled_minor::numeric <= captured_minor::numeric));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_refund_budget_deleted_at" ON "refund_budget" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_refund_budget_payment_id_unique" ON "refund_budget" ("payment_id");`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_refund_budget_environment_capture_id_unique" ON "refund_budget" ("environment", "capture_id");`);

    this.addSql(`create table if not exists "refund_intent" ("id" text not null, "payment_id" text not null, "business_key" text not null, "capture_id" text not null, "amount_minor" text not null, "currency_code" text check ("currency_code" in ('usd', 'eur')) not null, "environment" text check ("environment" in ('sandbox', 'live')) not null, "status" text check ("status" in ('prepared', 'dispatching', 'unknown', 'succeeded', 'cancelled')) not null default 'prepared', "attempt_id" text null, "dispatch_expires_at" timestamptz null, "external_refund_id" text null, "note" text null, "created_by" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "refund_intent_pkey" primary key ("id"), constraint refund_intent_amount_minor_format check (amount_minor ~ '^[1-9][0-9]{0,17}\$'));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_refund_intent_deleted_at" ON "refund_intent" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_refund_intent_payment_id_business_key_unique" ON "refund_intent" ("payment_id", "business_key");`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_refund_intent_external_refund_id_unique" ON "refund_intent" ("external_refund_id");`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_refund_intent_payment_id_created_at" ON "refund_intent" ("payment_id", "created_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "refund_budget" cascade;`);

    this.addSql(`drop table if exists "refund_intent" cascade;`);
  }

}
