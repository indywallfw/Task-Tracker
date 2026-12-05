-- Channels become members-only. Everyone active today stays in every existing channel, so nobody loses access.
INSERT INTO "channel_members" ("channel_id", "user_id")
SELECT c."id", u."id" FROM "channels" c CROSS JOIN "users" u
WHERE c."kind" = 'channel' AND u."active"
ON CONFLICT DO NOTHING;
