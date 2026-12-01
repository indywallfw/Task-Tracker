ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "waiting_on_id" uuid;
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "waiting_for" text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "waiting_since" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_waiting_on_id_users_id_fk" FOREIGN KEY ("waiting_on_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "tasks_waiting_on_idx" ON "tasks" USING btree ("waiting_on_id");
