ALTER TABLE "projects" ADD COLUMN "field_options" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "board_group" text DEFAULT '' NOT NULL;--> statement-breakpoint
-- Indywall's Launch Readiness Pipeline: one board per Notion category, in Notion's order
UPDATE "projects" SET
  "board_group" = 'Category',
  "field_options" = '{"Category":["Front-End Development","Feature Development","Module Deployment","Supplemental Tools","QA & Testing","Infrastructure & DevOps","Documentation & Compliance","Go-to-Market"],"Effort":["S - Small","M - Medium","L - Large","XL - Extra Large"]}'::jsonb
WHERE "key" = 'IW';
--> statement-breakpoint
-- Indyscan's Launch Readiness Pipeline: one board per gate, run left to right
UPDATE "projects" SET
  "board_group" = 'Gate',
  "field_options" = '{"Gate":["G0 Setup","G1 Foundations","G2 Web DAST","G3 Network","G4 Paid launch","G5 MVP complete"],"Category":["Decision","Architecture","Platform","Scanners","AI","Infra & DevOps","Security & Trust","QA & Gate run","Compliance & Legal","Go-to-Market"],"Effort":["S - Small","M - Medium","L - Large","XL - Extra Large"],"Lane":["A Platform","B Scanners","C Infra & AI","Business","All"]}'::jsonb
WHERE "key" = 'LRP';
