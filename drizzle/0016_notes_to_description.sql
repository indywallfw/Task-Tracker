-- Moves every task's "Notes" field into its description:
--   <h2>Context</h2> the notes
--   <h2>Details</h2> the old description, only where it adds something the notes don't say
-- The old Notion "Priority: / Status: / Task ID:" lines are dropped from descriptions (the old
-- refs stay as aliases). Originals are kept in task_notes_backup.
CREATE TABLE IF NOT EXISTS "task_notes_backup" (
	"task_id" uuid PRIMARY KEY NOT NULL,
	"notes" text NOT NULL,
	"description" text NOT NULL,
	"moved_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
INSERT INTO "task_notes_backup" ("task_id", "notes", "description")
SELECT "id", "properties"->>'Notes', coalesce("description", '')
FROM "tasks"
WHERE coalesce(btrim("properties"->>'Notes'), '') <> ''
ON CONFLICT DO NOTHING;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION pg_temp.plain(html text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT btrim(regexp_replace(
    replace(replace(replace(replace(replace(
      regexp_replace(regexp_replace(coalesce(html, ''), '<br\s*/?>|</p>|</li>|</h[1-6]>', ' ', 'g'), '<[^>]+>', '', 'g'),
    '&quot;', '"'), '&#39;', ''''), '&lt;', '<'), '&gt;', '>'), '&amp;', '&'),
  '\s+', ' ', 'g'))
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION pg_temp.notes_html(t text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT string_agg('<p>' || replace(p, E'\n', '<br>') || '</p>', '' ORDER BY n)
  FROM regexp_split_to_table(
    btrim(replace(replace(replace(replace(t, E'\r', ''), '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), E' \n\t'),
    E'\n[ \t]*\n+'
  ) WITH ORDINALITY AS s(p, n)
  WHERE btrim(p, E' \n\t') <> ''
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION pg_temp.strip_meta(html text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  -- the Notion import's trailing "Priority: …", "Status: …", "Task ID: …" lines, then emptied paragraphs
  SELECT btrim(regexp_replace(regexp_replace(regexp_replace(
    coalesce(html, ''),
    '(\n|<br\s*/?>)?(Priority|Status|Task ID): [^\n<]*', '', 'g'),
    '<p>(\s|<br\s*/?>)*</p>', '', 'g'),
    '(\s|<br\s*/?>)+</p>', '</p>', 'g'))
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION pg_temp.new_details(html text, notes text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  -- the same clean-up as the description's text, so e.g. "Indywall_<version>" matches on both sides
  n text := pg_temp.plain(notes);
  d text := pg_temp.strip_meta(html);
  m text;
BEGIN
  -- drop each paragraph and list item that only repeats what the notes already say
  -- (separate patterns: a Postgres regex with | alternatives is always greedy)
  FOR m IN SELECT (regexp_matches(d, '<p>.*?</p>', 'g'))[1] LOOP
    IF pg_temp.plain(m) = '' OR position(pg_temp.plain(m) IN n) > 0 THEN
      d := replace(d, m, '');
    END IF;
  END LOOP;
  FOR m IN SELECT (regexp_matches(d, '<li>.*?</li>', 'g'))[1] LOOP
    IF pg_temp.plain(m) = '' OR position(pg_temp.plain(m) IN n) > 0 THEN
      d := replace(d, m, '');
    END IF;
  END LOOP;
  -- lists left with no items
  d := regexp_replace(d, '<(ul|ol)>\s*</\1>', '', 'g');
  d := btrim(d, E' \n\t');
  IF pg_temp.plain(d) = '' OR position(pg_temp.plain(d) IN n) > 0 THEN
    RETURN '';
  END IF;
  RETURN '<h2>Details</h2>' || d;
END
$$;
--> statement-breakpoint
UPDATE "tasks" t
SET
  "description" = '<h2>Context</h2>' || pg_temp.notes_html(t."properties"->>'Notes') || pg_temp.new_details(t."description", t."properties"->>'Notes'),
  "properties" = t."properties" - 'Notes'
WHERE coalesce(btrim(t."properties"->>'Notes'), '') <> '';
--> statement-breakpoint
-- tasks whose Notes were blank just lose the empty value
UPDATE "tasks" SET "properties" = "properties" - 'Notes' WHERE "properties" ? 'Notes';
--> statement-breakpoint
UPDATE "projects" SET "fields" = array_remove("fields", 'Notes') WHERE 'Notes' = ANY("fields");
