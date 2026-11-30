CREATE TYPE "public"."release_status" AS ENUM('planned', 'active', 'launched');--> statement-breakpoint
CREATE TABLE "releases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"product_id" uuid NOT NULL,
	"version" text NOT NULL,
	"name" text DEFAULT '' NOT NULL,
	"kind" text DEFAULT 'update' NOT NULL,
	"status" "release_status" DEFAULT 'planned' NOT NULL,
	"stages" text[] DEFAULT '{}'::text[] NOT NULL,
	"passed_stages" text[] DEFAULT '{}'::text[] NOT NULL,
	"auto_advance" boolean DEFAULT true NOT NULL,
	"target_date" date,
	"launched_at" timestamp with time zone,
	"notes_doc_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "pipeline_closed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "default_assignee_id" uuid;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "release_id" uuid;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "stage" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "aliases" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "releases" ADD CONSTRAINT "releases_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "releases" ADD CONSTRAINT "releases_notes_doc_id_docs_id_fk" FOREIGN KEY ("notes_doc_id") REFERENCES "public"."docs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "releases_product_idx" ON "releases" USING btree ("product_id");--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_default_assignee_id_users_id_fk" FOREIGN KEY ("default_assignee_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_release_id_releases_id_fk" FOREIGN KEY ("release_id") REFERENCES "public"."releases"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tasks_release_idx" ON "tasks" USING btree ("release_id");--> statement-breakpoint
-- One project per category under each product (projects = where work lives).
CREATE TEMP TABLE cat_map (src text, category text, key text, name text, pos int);
--> statement-breakpoint
INSERT INTO cat_map VALUES
  ('IW','Front-End Development','IWFE','Front-End Development',1),
  ('IW','Feature Development','IWFD','Feature Development',2),
  ('IW','Module Deployment','IWMD','Module Deployment',3),
  ('IW','Supplemental Tools','IWST','Supplemental Tools',4),
  ('IW','QA & Testing','IWQA','QA & Testing',5),
  ('IW','Infrastructure & DevOps','IWOPS','Infrastructure & DevOps',6),
  ('IW','Documentation & Compliance','IWDOC','Documentation & Compliance',7),
  ('IW','Go-to-Market','IWGTM','Go-to-Market',8),
  ('LRP','Decision','ISDEC','Decisions',1),
  ('LRP','Architecture','ISARC','Architecture',2),
  ('LRP','Platform','ISPLAT','Platform',3),
  ('LRP','Scanners','ISSCAN','Scanners',4),
  ('LRP','AI','ISAI','AI',5),
  ('LRP','Infra & DevOps','ISOPS','Infra & DevOps',6),
  ('LRP','Security & Trust','ISSEC','Security & Trust',7),
  ('LRP','QA & Gate run','ISQA','QA & Gate runs',8),
  ('LRP','Compliance & Legal','ISLEG','Compliance & Legal',9),
  ('LRP','Go-to-Market','ISGTM','Go-to-Market',10);
--> statement-breakpoint
INSERT INTO "projects" ("name", "key", "description", "status", "product_id", "fields", "field_options", "created_by_id")
SELECT m.name, m.key, '', 'active', src.product_id,
  CASE WHEN m.src = 'IW' THEN ARRAY['Effort','Notes'] ELSE ARRAY['Effort','Exit criteria','Lane','Scanner','Source','Notes'] END,
  CASE WHEN m.src = 'IW' THEN '{"Effort":["S - Small","M - Medium","L - Large","XL - Extra Large"]}'::jsonb
       ELSE '{"Effort":["S - Small","M - Medium","L - Large","XL - Extra Large"],"Lane":["A Platform","B Scanners","C Infra & AI","Business","All"]}'::jsonb END,
  src.created_by_id
FROM cat_map m JOIN "projects" src ON src.key = m.src
WHERE NOT EXISTS (SELECT 1 FROM "projects" p WHERE p.key = m.key)
ORDER BY m.src, m.pos;
--> statement-breakpoint
-- Move each task to its category's project, renumbered in the old order; the old ref stays as an alias.
WITH moved AS (
  SELECT t.id, np.id AS new_project, src.key || '-' || t.number AS old_ref,
    row_number() OVER (PARTITION BY np.id ORDER BY t.number) AS n
  FROM "tasks" t
  JOIN "projects" src ON src.id = t.project_id AND src.key IN ('IW','LRP')
  JOIN cat_map m ON m.src = src.key AND m.category = t.properties->>'Category'
  JOIN "projects" np ON np.key = m.key
)
UPDATE "tasks" t SET project_id = moved.new_project, number = moved.n,
  aliases = array_append(t.aliases, moved.old_ref)
FROM moved WHERE moved.id = t.id;
--> statement-breakpoint
UPDATE "projects" p SET task_counter = coalesce((SELECT max(number) FROM "tasks" t WHERE t.project_id = p.id), 0)
WHERE p.key IN (SELECT key FROM cat_map);
--> statement-breakpoint
-- the old pipeline projects are archived once empty (kept, so old links still open)
UPDATE "projects" p SET archived = true
WHERE p.key IN ('IW','LRP') AND NOT EXISTS (SELECT 1 FROM "tasks" t WHERE t.project_id = p.id);
--> statement-breakpoint
-- Indywall versions: 1.0.14 and 1.0.15 shipped; the launch pipeline is the next version; 2.0.0 is ZTNA
INSERT INTO "releases" ("product_id", "version", "name", "kind", "status", "launched_at")
SELECT p.product_id, v.version, v.name, v.kind, v.status::release_status, CASE WHEN v.status = 'launched' THEN now() END
FROM (VALUES
  ('1.0.14','','update','launched'),
  ('1.0.15','','update','launched'),
  ('1.0.16','Launch','launch','active'),
  ('2.0.0','ZTNA','update','planned'),
  ('2.0.x','ZTNA follow-ups','update','planned')
) AS v(version, name, kind, status)
JOIN "projects" p ON p.key = 'IWFE'
WHERE p.product_id IS NOT NULL;
--> statement-breakpoint
-- Indyscan: the launch pipeline runs through the gates
INSERT INTO "releases" ("product_id", "version", "name", "kind", "status", "stages")
SELECT p.product_id, '1.0.0', 'Launch', 'launch', 'active',
  ARRAY['G0 Setup','G1 Foundations','G2 Web DAST','G3 Network','G4 Paid launch','G5 MVP complete']
FROM "projects" p WHERE p.key = 'ISPLAT' AND p.product_id IS NOT NULL;
--> statement-breakpoint
-- Label Indywall tasks by version: tags in the title win; finished work shipped by 1.0.15; open work is in the launch
UPDATE "tasks" t SET release_id = r.id
FROM "projects" p, "releases" r
WHERE p.id = t.project_id AND p.key LIKE 'IW%' AND r.product_id = p.product_id
  AND r.version = CASE
    WHEN t.title ~ '^\[1\.0\.14\]' THEN '1.0.14'
    WHEN t.title ~ '^\[2\.0\.x' THEN '2.0.x'
    WHEN t.title ~ '^\[2\.0 ' OR t.title ~ '\(for 2\.0\.0\)' THEN '2.0.0'
    WHEN t.title ~ '^\[ZTNA later' THEN NULL
    WHEN t.status = 'done' THEN '1.0.15'
    ELSE '1.0.16' END;
--> statement-breakpoint
-- Indyscan: every pipeline task is in the launch, in its gate
UPDATE "tasks" t SET release_id = r.id, stage = coalesce(t.properties->>'Gate', '')
FROM "projects" p, "releases" r
WHERE p.id = t.project_id AND p.key LIKE 'IS%' AND r.product_id = p.product_id AND r.version = '1.0.0';
--> statement-breakpoint
-- gates whose tasks are all done count as passed
UPDATE "releases" r SET passed_stages = coalesce((
  SELECT array_agg(s) FROM unnest(r.stages) s
  WHERE EXISTS (SELECT 1 FROM "tasks" t WHERE t.release_id = r.id AND t.stage = s)
    AND NOT EXISTS (SELECT 1 FROM "tasks" t WHERE t.release_id = r.id AND t.stage = s AND t.status <> 'done')
), '{}') WHERE cardinality(r.stages) > 0;
--> statement-breakpoint
-- new front-end work goes to the front-end lead
UPDATE "projects" SET default_assignee_id = (SELECT id FROM "users" WHERE email = 'csshah1122@gmail.com')
WHERE key = 'IWFE';
--> statement-breakpoint
-- every other product gets an empty launch pipeline
INSERT INTO "releases" ("product_id", "version", "name", "kind", "status")
SELECT pr.id, '1.0.0', 'Launch', 'launch', 'active' FROM "products" pr
WHERE NOT EXISTS (SELECT 1 FROM "releases" r WHERE r.product_id = pr.id);
--> statement-breakpoint
DROP TABLE cat_map;
