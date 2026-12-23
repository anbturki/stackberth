ALTER TABLE "service" ADD COLUMN "custom_domain_cf_hostname_id" text;--> statement-breakpoint
ALTER TABLE "service" ADD COLUMN "custom_domain_status" text;--> statement-breakpoint
CREATE UNIQUE INDEX "service_custom_domain_uidx" ON "service" USING btree ("custom_domain") WHERE "service"."deleted_at" IS NULL AND "service"."custom_domain" IS NOT NULL;