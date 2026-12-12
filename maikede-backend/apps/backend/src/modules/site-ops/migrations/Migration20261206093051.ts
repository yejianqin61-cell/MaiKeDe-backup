import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20261206093051 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`create table if not exists "site_op_item" ("id" text not null, "type" text check ("type" in ('banner', 'category_rec', 'topic')) not null, "title_en" text null, "title_zh" text null, "subtitle_en" text null, "subtitle_zh" text null, "image_url" text null, "link_url" text null, "category_handle" text null, "start_at" timestamptz null, "end_at" timestamptz null, "is_active" boolean not null default true, "sort_order" integer not null default 0, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "site_op_item_pkey" primary key ("id"));`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_site_op_item_deleted_at" ON "site_op_item" ("deleted_at") WHERE deleted_at IS NULL;`)
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "site_op_item" cascade;`)
  }
}
