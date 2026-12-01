CREATE TABLE IF NOT EXISTS "home_visits" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"last_at" timestamp with time zone DEFAULT now() NOT NULL,
	"prev_at" timestamp with time zone,
	"week_dismissed" date
);
--> statement-breakpoint
ALTER TABLE "home_visits" ADD CONSTRAINT "home_visits_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
