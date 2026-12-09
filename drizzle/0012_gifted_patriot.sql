ALTER TABLE "resumes" ADD COLUMN "parent_resume_id" text;--> statement-breakpoint
ALTER TABLE "resumes" ADD COLUMN "base_content_hash" text;--> statement-breakpoint
ALTER TABLE "resumes" ADD CONSTRAINT "resumes_parent_resume_id_resumes_id_fk" FOREIGN KEY ("parent_resume_id") REFERENCES "public"."resumes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "resumes_parent_idx" ON "resumes" USING btree ("user_id","parent_resume_id");