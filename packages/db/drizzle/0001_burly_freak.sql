CREATE TABLE "limit_increase_request" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"meter_kind" text,
	"note" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "limit_increase_request" ADD CONSTRAINT "limit_increase_request_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "limit_increase_request_org_idx" ON "limit_increase_request" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "limit_increase_request_status_idx" ON "limit_increase_request" USING btree ("status");