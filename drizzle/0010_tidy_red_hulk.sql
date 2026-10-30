CREATE TABLE "ai_usage_counters" (
	"user_id" text NOT NULL,
	"period" text NOT NULL,
	"operation" text NOT NULL,
	"used" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "ai_usage_counters_user_id_period_operation_pk" PRIMARY KEY("user_id","period","operation")
);
--> statement-breakpoint
CREATE TABLE "ai_usage_ledger" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"operation" text NOT NULL,
	"period" text NOT NULL,
	"idempotency_key" text NOT NULL,
	"status" text DEFAULT 'reserved' NOT NULL,
	"model" text,
	"input_tokens" integer,
	"output_tokens" integer,
	"micro_usd" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"settled_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "ai_usage_counters" ADD CONSTRAINT "ai_usage_counters_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_usage_ledger" ADD CONSTRAINT "ai_usage_ledger_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ai_usage_ledger_idempotency_idx" ON "ai_usage_ledger" USING btree ("idempotency_key");--> statement-breakpoint
CREATE INDEX "ai_usage_ledger_user_period_idx" ON "ai_usage_ledger" USING btree ("user_id","period");