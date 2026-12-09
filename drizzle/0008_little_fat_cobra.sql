CREATE TABLE "resume_revisions" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"resume_id" text NOT NULL,
	"base_revision_id" text,
	"application_id" text,
	"kind" text NOT NULL,
	"content" jsonb NOT NULL,
	"provenance" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"content_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "resumes" ADD COLUMN "provenance" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "resume_revisions" ADD CONSTRAINT "resume_revisions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resume_revisions" ADD CONSTRAINT "resume_revisions_resume_id_resumes_id_fk" FOREIGN KEY ("resume_id") REFERENCES "public"."resumes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resume_revisions" ADD CONSTRAINT "resume_revisions_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "resume_revisions_resume_created_idx" ON "resume_revisions" USING btree ("user_id","resume_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "resume_revisions_hash_idx" ON "resume_revisions" USING btree ("user_id","content_hash");--> statement-breakpoint
CREATE FUNCTION "resume_revisions_forbid_update"() RETURNS trigger AS $$
BEGIN
	-- The one change allowed is the foreign key's own ON DELETE SET NULL, which
	-- detaches a snapshot from a deleted application. Every other column must be
	-- identical, so a snapshot's content, hash and ownership can never move.
	IF OLD."application_id" IS NOT NULL
		AND NEW."application_id" IS NULL
		AND NEW."id" = OLD."id"
		AND NEW."user_id" = OLD."user_id"
		AND NEW."resume_id" = OLD."resume_id"
		AND NEW."base_revision_id" IS NOT DISTINCT FROM OLD."base_revision_id"
		AND NEW."kind" = OLD."kind"
		AND NEW."content" = OLD."content"
		AND NEW."provenance" = OLD."provenance"
		AND NEW."content_hash" = OLD."content_hash"
		AND NEW."created_at" = OLD."created_at"
	THEN
		RETURN NEW;
	END IF;
	RAISE EXCEPTION 'resume_revisions rows are immutable';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER "resume_revisions_immutable"
	BEFORE UPDATE ON "resume_revisions"
	FOR EACH ROW EXECUTE FUNCTION "resume_revisions_forbid_update"();
