ALTER TABLE "host_cluster" ADD COLUMN "cf_access_app_id" text;--> statement-breakpoint
ALTER TABLE "host_cluster" ADD COLUMN "cf_access_service_token_id" text;--> statement-breakpoint
ALTER TABLE "host_cluster" ADD COLUMN "cf_access_client_id" text;--> statement-breakpoint
ALTER TABLE "host_cluster" ADD COLUMN "cf_access_client_secret_encrypted_b64" text;