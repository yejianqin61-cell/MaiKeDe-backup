import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20261210231530 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table "review" add column "customer_id" text, add column "product_id" text;`)
    this.addSql(`do $backfill$
      begin
        if exists (select 1 from "review") then
          if to_regclass('review_review_customer_customer') is null or to_regclass('review_review_product_product') is null then
            raise exception 'Cannot backfill reviews without their original customer and product links';
          end if;
          if exists (
            select 1 from "review" r where
              (select count(*) from "review_review_customer_customer" c where c.review_id = r.id and c.deleted_at is null) <> 1
              or (select count(*) from "review_review_product_product" p where p.review_id = r.id and p.deleted_at is null) <> 1
          ) then
            raise exception 'Cannot backfill reviews with missing or ambiguous customer or product links';
          end if;
          update "review" r set customer_id = c.customer_id, product_id = p.product_id
          from "review_review_customer_customer" c, "review_review_product_product" p
          where c.review_id = r.id and p.review_id = r.id and c.deleted_at is null and p.deleted_at is null;
          if exists (select 1 from "review" group by customer_id, product_id having count(*) > 1) then
            raise exception 'Cannot backfill duplicate customer and product reviews; resolve duplicates before retrying';
          end if;
        end if;
      end
      $backfill$;`)
    this.addSql(`alter table "review" alter column "customer_id" set not null, alter column "product_id" set not null;`)
    this.addSql(`create unique index "IDX_review_customer_id_product_id_unique" on "review" ("customer_id", "product_id");`)
  }

  override async down(): Promise<void> {
    this.addSql(`drop index "IDX_review_customer_id_product_id_unique";`)
    this.addSql(`alter table "review" drop column "customer_id", drop column "product_id";`)
  }
}
