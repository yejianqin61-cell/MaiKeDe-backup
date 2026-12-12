import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20261212172500 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`create table if not exists "member_profile_policy" ("id" text not null, "require_company_for_enterprise" boolean not null default true, "require_company_for_all" boolean not null default false, "require_sales_domain" boolean not null default false, "require_purchase_purpose" boolean not null default true, "require_phone" boolean not null default false, "privacy_policy_version" text not null default '2026-12-v1', "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "member_profile_policy_pkey" primary key ("id"));`)
    this.addSql(`create table if not exists "tag_recommendation_rule" ("id" text not null, "target_tag" text not null, "title_en" text not null, "title_zh" text not null, "subtitle_en" text null, "subtitle_zh" text null, "product_handles" jsonb not null, "show_custom_inquiry_cta" boolean not null default false, "priority" integer not null default 0, "is_active" boolean not null default true, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "tag_recommendation_rule_pkey" primary key ("id"));`)
    this.addSql(`create table if not exists "coupon_rule" ("id" text not null, "code" text not null, "kind" text check ("kind" in ('threshold_fixed', 'percentage', 'new_customer')) not null, "currency_code" text null, "min_subtotal_minor" integer not null default 0, "value_minor" integer not null default 0, "percentage_bps" integer not null default 0, "max_discount_minor" integer null, "total_limit" integer not null default 100, "redeemed_count" integer not null default 0, "starts_at" timestamptz null, "ends_at" timestamptz null, "is_active" boolean not null default true, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "coupon_rule_pkey" primary key ("id"));`)
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_coupon_rule_code_unique" ON "coupon_rule" ("code");`)
    this.addSql(`create table if not exists "coupon_redemption" ("id" text not null, "coupon_id" text not null, "coupon_code" text not null, "customer_id" text not null, "business_key" text not null, "order_reference" text null, "subtotal_minor" integer not null, "discount_minor" integer not null, "currency_code" text not null, "line_allocations" jsonb not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "coupon_redemption_pkey" primary key ("id"));`)
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_coupon_redemption_coupon_customer_unique" ON "coupon_redemption" ("coupon_id", "customer_id");`)
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_coupon_redemption_customer_bkey_unique" ON "coupon_redemption" ("customer_id", "business_key");`)
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "coupon_redemption" cascade;`)
    this.addSql(`drop table if exists "coupon_rule" cascade;`)
    this.addSql(`drop table if exists "tag_recommendation_rule" cascade;`)
    this.addSql(`drop table if exists "member_profile_policy" cascade;`)
  }
}
