CREATE TABLE IF NOT EXISTS "github_commits" (
	"task_id" uuid NOT NULL,
	"sha" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "github_commits_task_id_sha_pk" PRIMARY KEY("task_id","sha")
);
--> statement-breakpoint
ALTER TABLE "github_commits" ADD CONSTRAINT "github_commits_task_id_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."tasks"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
-- commits already commented on
INSERT INTO "github_commits" ("task_id", "sha")
SELECT DISTINCT "task_id", substring("body" from '^GitHub: commit ([0-9a-f]{7}) ')
FROM "comments"
WHERE "author_id" IS NULL AND "body" ~ '^GitHub: commit [0-9a-f]{7} '
ON CONFLICT DO NOTHING;
--> statement-breakpoint
-- the two whose comments were deleted from IWFE-6 on 2026-12-01
INSERT INTO "github_commits" ("task_id", "sha")
SELECT t."id", s."sha"
FROM "tasks" t, (VALUES ('5b02d85'), ('a0a470a')) AS s("sha")
WHERE t."id" = '8d04f2f7-5730-431c-870c-654a12bb2cfc'
ON CONFLICT DO NOTHING;
