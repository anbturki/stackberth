CREATE TABLE "account" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp,
	"refresh_token_expires_at" timestamp,
	"scope" text,
	"password" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp NOT NULL
);
--> statement-breakpoint
CREATE TABLE "device_code" (
	"id" text PRIMARY KEY NOT NULL,
	"device_code" text NOT NULL,
	"user_code" text NOT NULL,
	"user_id" text,
	"expires_at" timestamp NOT NULL,
	"status" text NOT NULL,
	"last_polled_at" timestamp,
	"polling_interval" integer,
	"client_id" text,
	"scope" text
);
--> statement-breakpoint
CREATE TABLE "invitation" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"email" text NOT NULL,
	"role" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"expires_at" timestamp NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"inviter_id" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "member" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"user_id" text NOT NULL,
	"role" text DEFAULT 'member' NOT NULL,
	"created_at" timestamp NOT NULL
);
--> statement-breakpoint
CREATE TABLE "oauth_access_token" (
	"id" text PRIMARY KEY NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"access_token_expires_at" timestamp,
	"refresh_token_expires_at" timestamp,
	"client_id" text,
	"user_id" text,
	"scopes" text,
	"created_at" timestamp,
	"updated_at" timestamp,
	CONSTRAINT "oauth_access_token_access_token_unique" UNIQUE("access_token"),
	CONSTRAINT "oauth_access_token_refresh_token_unique" UNIQUE("refresh_token")
);
--> statement-breakpoint
CREATE TABLE "oauth_application" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text,
	"icon" text,
	"metadata" text,
	"client_id" text,
	"client_secret" text,
	"redirect_urls" text,
	"type" text,
	"disabled" boolean DEFAULT false,
	"user_id" text,
	"created_at" timestamp,
	"updated_at" timestamp,
	CONSTRAINT "oauth_application_client_id_unique" UNIQUE("client_id")
);
--> statement-breakpoint
CREATE TABLE "oauth_consent" (
	"id" text PRIMARY KEY NOT NULL,
	"client_id" text,
	"user_id" text,
	"scopes" text,
	"created_at" timestamp,
	"updated_at" timestamp,
	"consent_given" boolean
);
--> statement-breakpoint
CREATE TABLE "organization" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"logo" text,
	"created_at" timestamp NOT NULL,
	"metadata" text,
	"tenant_id" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "session" (
	"id" text PRIMARY KEY NOT NULL,
	"expires_at" timestamp NOT NULL,
	"token" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"user_id" text NOT NULL,
	"active_organization_id" text,
	"impersonated_by" text,
	CONSTRAINT "session_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "user" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	"role" text,
	"banned" boolean DEFAULT false,
	"ban_reason" text,
	"ban_expires" timestamp,
	"tenant_id" text,
	CONSTRAINT "user_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "verification" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "build_job" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"service_id" text NOT NULL,
	"environment_id" text NOT NULL,
	"service_deploy_id" text,
	"source_kind" text DEFAULT 'git' NOT NULL,
	"archive_key" text,
	"commit_sha" text,
	"commit_message" text,
	"commit_author_login" text,
	"branch" text,
	"dockerfile_path" text NOT NULL,
	"build_context" text NOT NULL,
	"build_args" jsonb,
	"status" text NOT NULL,
	"status_message" text,
	"triggered_by" text NOT NULL,
	"image_ref" text,
	"k8s_job_name" text,
	"k8s_namespace" text,
	"queued_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "build_step" (
	"id" text PRIMARY KEY NOT NULL,
	"build_job_id" text NOT NULL,
	"ordinal" integer NOT NULL,
	"name" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"status_message" text,
	"log_bytes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cluster_bootstrap_event" (
	"id" text PRIMARY KEY NOT NULL,
	"host_cluster_id" text NOT NULL,
	"device_code" text,
	"stage" text NOT NULL,
	"status" text NOT NULL,
	"message" text,
	"duration_ms" integer,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cluster_bootstrap_token" (
	"id" text PRIMARY KEY NOT NULL,
	"host_cluster_id" text NOT NULL,
	"device_code" text NOT NULL,
	"approved_by_user_id" text NOT NULL,
	"requested_role" text DEFAULT 'server' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"consumed_at" timestamp with time zone,
	"handback_consumed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cluster_bootstrap_token_device_code_unique" UNIQUE("device_code")
);
--> statement-breakpoint
CREATE TABLE "cluster_node" (
	"id" text PRIMARY KEY NOT NULL,
	"host_cluster_id" text NOT NULL,
	"role" text NOT NULL,
	"hostname" text NOT NULL,
	"k3s_node_name" text,
	"public_ip" text,
	"join_state" text DEFAULT 'pending' NOT NULL,
	"join_error" text,
	"joined_at" timestamp with time zone,
	"last_seen_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cluster" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"slug" text NOT NULL,
	"display_name" text NOT NULL,
	"kind" text NOT NULL,
	"tier" text DEFAULT 'hobby' NOT NULL,
	"resource_overrides" jsonb,
	"host_namespace" text NOT NULL,
	"vcluster_name" text NOT NULL,
	"ingress_class_name" text DEFAULT 'traefik' NOT NULL,
	"status" text NOT NULL,
	"status_message" text,
	"kubeconfig_secret_ref" text,
	"security_template_revision" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ready_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "device_auth_intent" (
	"user_code" text PRIMARY KEY NOT NULL,
	"host_cluster_id" text NOT NULL,
	"requested_role" text DEFAULT 'server' NOT NULL,
	"preflight_summary" jsonb,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "environment_env_var" (
	"id" text PRIMARY KEY NOT NULL,
	"environment_id" text NOT NULL,
	"key" text NOT NULL,
	"value_ct" "bytea" NOT NULL,
	"is_secret" boolean DEFAULT true NOT NULL,
	"scope" text DEFAULT 'runtime' NOT NULL,
	"source" text DEFAULT 'user' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "environment" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"slug" text NOT NULL,
	"display_name" text NOT NULL,
	"is_production" boolean DEFAULT false NOT NULL,
	"sleep_schedule" text DEFAULT 'off' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "environment_sleep_schedule_check" CHECK ("environment"."sleep_schedule" IN ('off', 'nights', 'nights-weekends')),
	CONSTRAINT "environment_no_prod_sleep" CHECK (NOT "environment"."is_production" OR "environment"."sleep_schedule" = 'off')
);
--> statement-breakpoint
CREATE TABLE "github_webhook_event" (
	"id" text PRIMARY KEY NOT NULL,
	"delivery_id" text NOT NULL,
	"event_type" text NOT NULL,
	"installation_id" bigint,
	"payload" jsonb NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone,
	"handler_errors" jsonb
);
--> statement-breakpoint
CREATE TABLE "host_cluster_addon_event" (
	"id" text PRIMARY KEY NOT NULL,
	"host_cluster_addon_id" text NOT NULL,
	"stage" text NOT NULL,
	"status" text NOT NULL,
	"message" text,
	"duration_ms" integer,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "host_cluster_addon" (
	"id" text PRIMARY KEY NOT NULL,
	"host_cluster_id" text NOT NULL,
	"kind" text NOT NULL,
	"state" text DEFAULT 'pending' NOT NULL,
	"helm_release_name" text NOT NULL,
	"helm_release_label" text NOT NULL,
	"namespace" text NOT NULL,
	"chart_repo" text NOT NULL,
	"chart_name" text NOT NULL,
	"chart_version" text NOT NULL,
	"values_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"active_job_name" text,
	"error_message" text,
	"installed_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "host_cluster_addon_kind_check" CHECK (kind IN ('longhorn', 'cert-manager', 'external-dns', 'velero', 'kube-prometheus-stack', 'metallb', 'metrics-server', 'zot', 'cloudnative-pg', 'keda', 'keda-http', 'kube-green')),
	CONSTRAINT "host_cluster_addon_state_check" CHECK (state IN ('pending', 'installing', 'installed', 'uninstalling', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "host_cluster" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"slug" text NOT NULL,
	"display_name" text NOT NULL,
	"region" text NOT NULL,
	"provider" text NOT NULL,
	"tailscale_tag" text NOT NULL,
	"cluster_mesh_group_id" text,
	"bootstrap_state" text DEFAULT 'pending' NOT NULL,
	"bootstrap_error" text,
	"reach_mode" text DEFAULT 'public-ip' NOT NULL,
	"ingress_public_ips" text[] DEFAULT '{}'::text[] NOT NULL,
	"cf_tunnel_id" text,
	"cf_tunnel_token_encrypted_b64" text,
	"registry_mode" text DEFAULT 'zot-addon' NOT NULL,
	"capacity_autosize_mode" text DEFAULT 'off' NOT NULL,
	"tier" text DEFAULT 'hobby' NOT NULL,
	"resource_overrides" jsonb,
	"registry_host" text,
	"registry_storage_bucket" text,
	"registry_storage_endpoint" text,
	"registry_storage_creds_encrypted_b64" text,
	"tailscale_oauth_client_id" text,
	"tailscale_oauth_client_secret_encrypted_b64" text,
	"tailscale_operator_oauth_client_id" text,
	"tailscale_operator_oauth_client_secret_encrypted_b64" text,
	"kubeconfig_encrypted_b64" text,
	"kubeconfig_attached_at" timestamp with time zone,
	"k3s_join_token_encrypted_b64" text,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "managed_service" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"project_id" text NOT NULL,
	"environment_id" text NOT NULL,
	"kind" text NOT NULL,
	"slug" text NOT NULL,
	"display_name" text NOT NULL,
	"spec" jsonb NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"status_message" text,
	"network_scope" text DEFAULT 'project' NOT NULL,
	"env_var_key" text,
	"attach_to_all_services" boolean DEFAULT true NOT NULL,
	"attach_service_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"password_rotation" jsonb DEFAULT '{"state":"idle"}'::jsonb NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "managed_service_kind_check" CHECK ("managed_service"."kind" IN ('postgres', 'redis', 'object-store')),
	CONSTRAINT "managed_service_status_check" CHECK ("managed_service"."status" IN ('pending', 'syncing', 'healthy', 'failed', 'superseded')),
	CONSTRAINT "managed_service_network_scope_check" CHECK ("managed_service"."network_scope" IN ('public', 'project', 'workspace'))
);
--> statement-breakpoint
CREATE TABLE "mcp_workspace_selection" (
	"user_id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "organization_secret_dek" (
	"organization_id" text PRIMARY KEY NOT NULL,
	"dek_wrapped" "bytea" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "project_env_var" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"key" text NOT NULL,
	"value_ct" "bytea" NOT NULL,
	"is_secret" boolean DEFAULT true NOT NULL,
	"scope" text DEFAULT 'runtime' NOT NULL,
	"source" text DEFAULT 'user' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "project" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"slug" text NOT NULL,
	"display_name" text NOT NULL,
	"cluster_id" text,
	"network_policy_posture" text DEFAULT 'deny_by_default' NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "provider_credentials" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"kind" text NOT NULL,
	"label" text NOT NULL,
	"account" text NOT NULL,
	"auth_method" text NOT NULL,
	"payload_encrypted_b64" text NOT NULL,
	"status" text DEFAULT 'unverified' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "service_deploy_token" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"service_id" text NOT NULL,
	"token_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "service_deploy" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"cluster_id" text,
	"slug" text NOT NULL,
	"kind" text NOT NULL,
	"spec" jsonb NOT NULL,
	"status" text NOT NULL,
	"status_message" text,
	"applied_revision" text,
	"service_id" text,
	"environment_id" text NOT NULL,
	"commit_sha" text,
	"commit_message" text,
	"commit_author_login" text,
	"triggered_by" text,
	"github_deployment_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "service_env_var" (
	"id" text PRIMARY KEY NOT NULL,
	"service_id" text NOT NULL,
	"environment_id" text NOT NULL,
	"key" text NOT NULL,
	"value_ct" "bytea" NOT NULL,
	"is_secret" boolean DEFAULT true NOT NULL,
	"scope" text DEFAULT 'runtime' NOT NULL,
	"source" text DEFAULT 'user' NOT NULL,
	"source_link_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "service" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"project_id" text NOT NULL,
	"slug" text NOT NULL,
	"display_name" text NOT NULL,
	"kind" text DEFAULT 'web' NOT NULL,
	"repo_full_name" text,
	"installation_id" bigint,
	"default_branch" text DEFAULT 'main' NOT NULL,
	"source_kind" text DEFAULT 'git' NOT NULL,
	"archive_key" text,
	"builder" text DEFAULT 'dockerfile' NOT NULL,
	"dockerfile_path" text DEFAULT 'Dockerfile' NOT NULL,
	"build_context" text DEFAULT '.' NOT NULL,
	"image_ref" text,
	"port" integer DEFAULT 3000 NOT NULL,
	"custom_domain" text,
	"network_scope" text DEFAULT 'public' NOT NULL,
	"env_change_strategy" text DEFAULT 'redeploy' NOT NULL,
	"replicas" integer,
	"cpu" text,
	"memory" text,
	"health_check_path" text,
	"health_check_initial_delay_seconds" integer,
	"max_replicas" integer,
	"autoscale_cpu_percent" integer,
	"scale_to_zero" boolean DEFAULT false NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text NOT NULL,
	CONSTRAINT "service_replicas_bounds" CHECK ("service"."replicas" IS NULL OR ("service"."replicas" >= 1 AND "service"."replicas" <= 50)),
	CONSTRAINT "service_max_replicas_bounds" CHECK ("service"."max_replicas" IS NULL OR ("service"."max_replicas" >= 2 AND "service"."max_replicas" <= 50)),
	CONSTRAINT "service_autoscale_cpu_percent_bounds" CHECK ("service"."autoscale_cpu_percent" IS NULL OR ("service"."autoscale_cpu_percent" >= 10 AND "service"."autoscale_cpu_percent" <= 90)),
	CONSTRAINT "service_health_check_initial_delay_bounds" CHECK ("service"."health_check_initial_delay_seconds" IS NULL OR ("service"."health_check_initial_delay_seconds" >= 0 AND "service"."health_check_initial_delay_seconds" <= 300)),
	CONSTRAINT "service_health_check_path_bounds" CHECK ("service"."health_check_path" IS NULL OR (length("service"."health_check_path") <= 256 AND "service"."health_check_path" LIKE '/%')),
	CONSTRAINT "service_cpu_format" CHECK ("service"."cpu" IS NULL OR "service"."cpu" ~ '^[0-9]+m?$'),
	CONSTRAINT "service_memory_format" CHECK ("service"."memory" IS NULL OR "service"."memory" ~ '^[0-9]+(Mi|Gi)$'),
	CONSTRAINT "service_network_scope_check" CHECK ("service"."network_scope" IN ('public', 'project', 'workspace')),
	CONSTRAINT "service_scale_to_zero_requires_public" CHECK (NOT "service"."scale_to_zero" OR "service"."network_scope" = 'public'),
	CONSTRAINT "service_scale_to_zero_excludes_hpa" CHECK (NOT "service"."scale_to_zero" OR "service"."max_replicas" IS NULL)
);
--> statement-breakpoint
CREATE TABLE "template_instance" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"project_id" text NOT NULL,
	"environment_id" text NOT NULL,
	"template_id" text NOT NULL,
	"template_version_id" text NOT NULL,
	"slug" text NOT NULL,
	"display_name" text NOT NULL,
	"overrides" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"status_message" text,
	"attach_to_all_services" boolean DEFAULT false NOT NULL,
	"attach_targets" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"injected_env" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "template_instance_status_check" CHECK ("template_instance"."status" IN ('pending', 'applying', 'healthy', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "template_version" (
	"id" text PRIMARY KEY NOT NULL,
	"template_id" text NOT NULL,
	"version" text NOT NULL,
	"spec" jsonb NOT NULL,
	"deprecated_at" timestamp with time zone,
	"removed_at" timestamp with time zone,
	"published_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "template" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text,
	"slug" text NOT NULL,
	"display_name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"category" text NOT NULL,
	"icon" text,
	"visibility" text DEFAULT 'private' NOT NULL,
	"created_by" text,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "template_visibility_check" CHECK ("template"."visibility" IN ('private', 'public'))
);
--> statement-breakpoint
CREATE TABLE "tenant_keyring" (
	"tenant_id" text PRIMARY KEY NOT NULL,
	"root_key_wrapped" "bytea" NOT NULL,
	"registry_signing_version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tenant" (
	"id" text PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"display_name" text NOT NULL,
	"logo_url" text,
	"primary_color" text,
	"secondary_color" text,
	"custom_domain" text,
	"custom_domain_status" text,
	"cf_hostname_id" text,
	"subdomain" text,
	"cf_dns_record_id" text,
	"host_cluster_id" text,
	"white_label" boolean DEFAULT false NOT NULL,
	"allow_self_serve_signup" boolean DEFAULT false NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitation" ADD CONSTRAINT "invitation_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitation" ADD CONSTRAINT "invitation_inviter_id_user_id_fk" FOREIGN KEY ("inviter_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member" ADD CONSTRAINT "member_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member" ADD CONSTRAINT "member_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauth_access_token" ADD CONSTRAINT "oauth_access_token_client_id_oauth_application_client_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."oauth_application"("client_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauth_access_token" ADD CONSTRAINT "oauth_access_token_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauth_application" ADD CONSTRAINT "oauth_application_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauth_consent" ADD CONSTRAINT "oauth_consent_client_id_oauth_application_client_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."oauth_application"("client_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauth_consent" ADD CONSTRAINT "oauth_consent_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "build_job" ADD CONSTRAINT "build_job_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "build_job" ADD CONSTRAINT "build_job_service_id_service_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."service"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "build_job" ADD CONSTRAINT "build_job_environment_id_environment_id_fk" FOREIGN KEY ("environment_id") REFERENCES "public"."environment"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "build_job" ADD CONSTRAINT "build_job_service_deploy_id_service_deploy_id_fk" FOREIGN KEY ("service_deploy_id") REFERENCES "public"."service_deploy"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "build_step" ADD CONSTRAINT "build_step_build_job_id_build_job_id_fk" FOREIGN KEY ("build_job_id") REFERENCES "public"."build_job"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cluster_bootstrap_event" ADD CONSTRAINT "cluster_bootstrap_event_host_cluster_id_host_cluster_id_fk" FOREIGN KEY ("host_cluster_id") REFERENCES "public"."host_cluster"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cluster_bootstrap_token" ADD CONSTRAINT "cluster_bootstrap_token_host_cluster_id_host_cluster_id_fk" FOREIGN KEY ("host_cluster_id") REFERENCES "public"."host_cluster"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cluster_bootstrap_token" ADD CONSTRAINT "cluster_bootstrap_token_approved_by_user_id_user_id_fk" FOREIGN KEY ("approved_by_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cluster_node" ADD CONSTRAINT "cluster_node_host_cluster_id_host_cluster_id_fk" FOREIGN KEY ("host_cluster_id") REFERENCES "public"."host_cluster"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cluster" ADD CONSTRAINT "cluster_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_auth_intent" ADD CONSTRAINT "device_auth_intent_host_cluster_id_host_cluster_id_fk" FOREIGN KEY ("host_cluster_id") REFERENCES "public"."host_cluster"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "environment_env_var" ADD CONSTRAINT "environment_env_var_environment_id_environment_id_fk" FOREIGN KEY ("environment_id") REFERENCES "public"."environment"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "environment" ADD CONSTRAINT "environment_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "host_cluster_addon_event" ADD CONSTRAINT "host_cluster_addon_event_host_cluster_addon_id_host_cluster_addon_id_fk" FOREIGN KEY ("host_cluster_addon_id") REFERENCES "public"."host_cluster_addon"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "host_cluster_addon" ADD CONSTRAINT "host_cluster_addon_host_cluster_id_host_cluster_id_fk" FOREIGN KEY ("host_cluster_id") REFERENCES "public"."host_cluster"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "host_cluster" ADD CONSTRAINT "host_cluster_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "managed_service" ADD CONSTRAINT "managed_service_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "managed_service" ADD CONSTRAINT "managed_service_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "managed_service" ADD CONSTRAINT "managed_service_environment_id_environment_id_fk" FOREIGN KEY ("environment_id") REFERENCES "public"."environment"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mcp_workspace_selection" ADD CONSTRAINT "mcp_workspace_selection_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mcp_workspace_selection" ADD CONSTRAINT "mcp_workspace_selection_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_secret_dek" ADD CONSTRAINT "organization_secret_dek_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_env_var" ADD CONSTRAINT "project_env_var_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_cluster_id_cluster_id_fk" FOREIGN KEY ("cluster_id") REFERENCES "public"."cluster"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_deploy_token" ADD CONSTRAINT "service_deploy_token_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_deploy_token" ADD CONSTRAINT "service_deploy_token_service_id_service_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."service"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_deploy" ADD CONSTRAINT "service_deploy_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_deploy" ADD CONSTRAINT "service_deploy_cluster_id_cluster_id_fk" FOREIGN KEY ("cluster_id") REFERENCES "public"."cluster"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_deploy" ADD CONSTRAINT "service_deploy_service_id_service_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."service"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_deploy" ADD CONSTRAINT "service_deploy_environment_id_environment_id_fk" FOREIGN KEY ("environment_id") REFERENCES "public"."environment"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_env_var" ADD CONSTRAINT "service_env_var_service_id_service_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."service"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_env_var" ADD CONSTRAINT "service_env_var_environment_id_environment_id_fk" FOREIGN KEY ("environment_id") REFERENCES "public"."environment"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service" ADD CONSTRAINT "service_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service" ADD CONSTRAINT "service_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service" ADD CONSTRAINT "service_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "template_instance" ADD CONSTRAINT "template_instance_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "template_instance" ADD CONSTRAINT "template_instance_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "template_instance" ADD CONSTRAINT "template_instance_environment_id_environment_id_fk" FOREIGN KEY ("environment_id") REFERENCES "public"."environment"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "template_instance" ADD CONSTRAINT "template_instance_template_id_template_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."template"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "template_instance" ADD CONSTRAINT "template_instance_template_version_id_template_version_id_fk" FOREIGN KEY ("template_version_id") REFERENCES "public"."template_version"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "template_version" ADD CONSTRAINT "template_version_template_id_template_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."template"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "template" ADD CONSTRAINT "template_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "template" ADD CONSTRAINT "template_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tenant_keyring" ADD CONSTRAINT "tenant_keyring_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "account_userId_idx" ON "account" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "device_code_device_code_uidx" ON "device_code" USING btree ("device_code");--> statement-breakpoint
CREATE INDEX "device_code_user_code_idx" ON "device_code" USING btree ("user_code");--> statement-breakpoint
CREATE INDEX "invitation_organizationId_idx" ON "invitation" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "invitation_email_idx" ON "invitation" USING btree ("email");--> statement-breakpoint
CREATE INDEX "member_organizationId_idx" ON "member" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "member_userId_idx" ON "member" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "member_user_org_uidx" ON "member" USING btree ("user_id","organization_id");--> statement-breakpoint
CREATE INDEX "oauthAccessToken_clientId_idx" ON "oauth_access_token" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "oauthAccessToken_userId_idx" ON "oauth_access_token" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "oauthApplication_userId_idx" ON "oauth_application" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "oauthConsent_clientId_idx" ON "oauth_consent" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "oauthConsent_userId_idx" ON "oauth_consent" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "organization_tenant_slug_uidx" ON "organization" USING btree ("tenant_id","slug");--> statement-breakpoint
CREATE INDEX "organization_tenantId_idx" ON "organization" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "session_userId_idx" ON "session" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "user_tenantId_idx" ON "user" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "verification_identifier_idx" ON "verification" USING btree ("identifier");--> statement-breakpoint
CREATE INDEX "build_job_service_idx" ON "build_job" USING btree ("service_id");--> statement-breakpoint
CREATE INDEX "build_job_environment_idx" ON "build_job" USING btree ("environment_id");--> statement-breakpoint
CREATE INDEX "build_job_status_queued_at_idx" ON "build_job" USING btree ("status","queued_at");--> statement-breakpoint
CREATE INDEX "build_job_org_idx" ON "build_job" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "build_step_job_ordinal_uidx" ON "build_step" USING btree ("build_job_id","ordinal");--> statement-breakpoint
CREATE INDEX "cluster_bootstrap_event_cluster_time_idx" ON "cluster_bootstrap_event" USING btree ("host_cluster_id","occurred_at");--> statement-breakpoint
CREATE UNIQUE INDEX "cluster_node_host_cluster_hostname_uidx" ON "cluster_node" USING btree ("host_cluster_id","hostname") WHERE "cluster_node"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "cluster_node_host_cluster_idx" ON "cluster_node" USING btree ("host_cluster_id");--> statement-breakpoint
CREATE INDEX "cluster_org_idx" ON "cluster" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "cluster_org_slug_unique" ON "cluster" USING btree ("organization_id","slug");--> statement-breakpoint
CREATE UNIQUE INDEX "environment_env_var_env_key_uidx" ON "environment_env_var" USING btree ("environment_id","key");--> statement-breakpoint
CREATE INDEX "environment_env_var_env_idx" ON "environment_env_var" USING btree ("environment_id");--> statement-breakpoint
CREATE UNIQUE INDEX "environment_project_slug_uidx" ON "environment" USING btree ("project_id","slug");--> statement-breakpoint
CREATE UNIQUE INDEX "github_webhook_event_delivery_uidx" ON "github_webhook_event" USING btree ("delivery_id");--> statement-breakpoint
CREATE INDEX "github_webhook_event_type_received_idx" ON "github_webhook_event" USING btree ("event_type","received_at");--> statement-breakpoint
CREATE INDEX "github_webhook_event_installation_idx" ON "github_webhook_event" USING btree ("installation_id");--> statement-breakpoint
CREATE INDEX "host_cluster_addon_event_addon_time_idx" ON "host_cluster_addon_event" USING btree ("host_cluster_addon_id","occurred_at");--> statement-breakpoint
CREATE UNIQUE INDEX "host_cluster_addon_event_addon_stage_status_uidx" ON "host_cluster_addon_event" USING btree ("host_cluster_addon_id","stage","status");--> statement-breakpoint
CREATE UNIQUE INDEX "host_cluster_addon_cluster_kind_uidx" ON "host_cluster_addon" USING btree ("host_cluster_id","kind") WHERE "host_cluster_addon"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "host_cluster_addon_cluster_idx" ON "host_cluster_addon" USING btree ("host_cluster_id");--> statement-breakpoint
CREATE UNIQUE INDEX "host_cluster_tenant_slug_uidx" ON "host_cluster" USING btree ("tenant_id","slug") WHERE "host_cluster"."deleted_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "host_cluster_tailscale_tag_uidx" ON "host_cluster" USING btree ("tailscale_tag") WHERE "host_cluster"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "host_cluster_tenant_idx" ON "host_cluster" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "managed_service_project_slug_uidx" ON "managed_service" USING btree ("project_id","slug") WHERE "managed_service"."deleted_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "managed_service_project_env_var_key_uidx" ON "managed_service" USING btree ("project_id","environment_id","env_var_key") WHERE "managed_service"."env_var_key" IS NOT NULL AND "managed_service"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "managed_service_project_idx" ON "managed_service" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "managed_service_environment_idx" ON "managed_service" USING btree ("environment_id");--> statement-breakpoint
CREATE INDEX "managed_service_org_kind_idx" ON "managed_service" USING btree ("organization_id","kind");--> statement-breakpoint
CREATE UNIQUE INDEX "project_env_var_project_key_uidx" ON "project_env_var" USING btree ("project_id","key");--> statement-breakpoint
CREATE INDEX "project_env_var_project_idx" ON "project_env_var" USING btree ("project_id");--> statement-breakpoint
CREATE UNIQUE INDEX "project_org_slug_uidx" ON "project" USING btree ("organization_id","slug") WHERE "project"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "project_org_idx" ON "project" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "provider_credentials_org_idx" ON "provider_credentials" USING btree ("org_id");--> statement-breakpoint
CREATE UNIQUE INDEX "service_deploy_token_hash_uidx" ON "service_deploy_token" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "service_deploy_token_service_idx" ON "service_deploy_token" USING btree ("service_id");--> statement-breakpoint
CREATE INDEX "service_deploy_org_idx" ON "service_deploy" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "service_deploy_cluster_idx" ON "service_deploy" USING btree ("cluster_id");--> statement-breakpoint
CREATE INDEX "service_deploy_service_idx" ON "service_deploy" USING btree ("service_id");--> statement-breakpoint
CREATE INDEX "service_deploy_environment_idx" ON "service_deploy" USING btree ("environment_id");--> statement-breakpoint
CREATE UNIQUE INDEX "service_env_var_service_env_key_uidx" ON "service_env_var" USING btree ("service_id","environment_id","key");--> statement-breakpoint
CREATE INDEX "service_env_var_service_env_idx" ON "service_env_var" USING btree ("service_id","environment_id");--> statement-breakpoint
CREATE UNIQUE INDEX "service_project_slug_uidx" ON "service" USING btree ("project_id","slug");--> statement-breakpoint
CREATE INDEX "service_repo_lookup_idx" ON "service" USING btree ("installation_id","repo_full_name","default_branch");--> statement-breakpoint
CREATE INDEX "service_project_idx" ON "service" USING btree ("project_id");--> statement-breakpoint
CREATE UNIQUE INDEX "template_instance_project_env_slug_uidx" ON "template_instance" USING btree ("project_id","environment_id","slug") WHERE "template_instance"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "template_instance_project_idx" ON "template_instance" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "template_instance_template_idx" ON "template_instance" USING btree ("template_id");--> statement-breakpoint
CREATE INDEX "template_instance_org_idx" ON "template_instance" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "template_version_template_version_uidx" ON "template_version" USING btree ("template_id","version");--> statement-breakpoint
CREATE INDEX "template_version_template_idx" ON "template_version" USING btree ("template_id");--> statement-breakpoint
CREATE UNIQUE INDEX "template_org_slug_uidx" ON "template" USING btree ("organization_id","slug") WHERE "template"."deleted_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "template_builtin_slug_uidx" ON "template" USING btree ("slug") WHERE "template"."organization_id" IS NULL AND "template"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "template_visibility_idx" ON "template" USING btree ("visibility");--> statement-breakpoint
CREATE UNIQUE INDEX "tenant_slug_uidx" ON "tenant" USING btree ("slug") WHERE "tenant"."deleted_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "tenant_custom_domain_uidx" ON "tenant" USING btree ("custom_domain") WHERE "tenant"."deleted_at" IS NULL AND "tenant"."custom_domain" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "tenant_cf_hostname_id_uidx" ON "tenant" USING btree ("cf_hostname_id") WHERE "tenant"."cf_hostname_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "tenant_subdomain_uidx" ON "tenant" USING btree ("subdomain") WHERE "tenant"."deleted_at" IS NULL AND "tenant"."subdomain" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "tenant_cf_dns_record_id_uidx" ON "tenant" USING btree ("cf_dns_record_id") WHERE "tenant"."cf_dns_record_id" IS NOT NULL;