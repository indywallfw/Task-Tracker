-- the VAPT Scanner Suite pages are now the Indyscan Suite, part of the Indyscan product
UPDATE "docs" SET
  "content" = replace(replace(replace("content",
    'a separate product from Indywall Firewall. It is kept in this workspace for now; everything for the Scanner Suite lives under this page.',
    'part of the Indyscan product. Everything for it lives under this page.'),
    'VAPT Scanner Suite', 'Indyscan Suite'),
    'the Scanner Suite', 'the Indyscan Suite'),
  "content_text" = replace(replace(replace("content_text",
    'a separate product from Indywall Firewall. It is kept in this workspace for now; everything for the Scanner Suite lives under this page.',
    'part of the Indyscan product. Everything for it lives under this page.'),
    'VAPT Scanner Suite', 'Indyscan Suite'),
    'the Scanner Suite', 'the Indyscan Suite'),
  "title" = replace("title", 'VAPT Scanner Suite', 'Indyscan Suite')
WHERE "content" LIKE '%Scanner Suite%' OR "title" LIKE '%VAPT Scanner Suite%';
--> statement-breakpoint
UPDATE "projects" SET
  "description" = replace("description", 'VAPT Scanner Suite', 'Indyscan Suite'),
  "plan" = replace("plan", 'VAPT Scanner Suite', 'Indyscan Suite')
WHERE "description" LIKE '%VAPT Scanner Suite%' OR "plan" LIKE '%VAPT Scanner Suite%';
--> statement-breakpoint
UPDATE "products" SET
  "description" = replace("description", 'VAPT Scanner Suite', 'Indyscan Suite'),
  "sprint_plan" = replace("sprint_plan", 'VAPT Scanner Suite', 'Indyscan Suite')
WHERE "description" LIKE '%VAPT Scanner Suite%' OR "sprint_plan" LIKE '%VAPT Scanner Suite%';
