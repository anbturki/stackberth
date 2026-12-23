CREATE TABLE "spend_cap" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"meter_kind" text NOT NULL,
	"cap_amount" double precision NOT NULL,
	"pause_at_cap" boolean DEFAULT false NOT NULL,
	"notified_threshold" integer,
	"notified_window_start" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "spend_cap_org_meter_uq" UNIQUE("organization_id","meter_kind")
);
--> statement-breakpoint
ALTER TABLE "spend_cap" ADD CONSTRAINT "spend_cap_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;