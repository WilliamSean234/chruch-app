-- Warna template berlaku untuk semua acara dari template itu, dan Ibadah Minggu 1 dan 2 selalu sama.
-- Pasangan Minggu yang belum berwarna mengikuti pasangannya yang sudah berwarna.
UPDATE "EventTemplate" t SET "colorKey" = p."colorKey"
FROM "EventTemplate" p
WHERE t."colorKey" IS NULL AND p."colorKey" IS NOT NULL AND t."tenantId" = p."tenantId" AND t."deletedAt" IS NULL AND p."deletedAt" IS NULL
  AND t.id <> p.id AND t.name ~* '^ibadah minggu\s*[-–]?\s*(ii|i|2|1)$' AND p.name ~* '^ibadah minggu\s*[-–]?\s*(ii|i|2|1)$';

UPDATE "Event" e SET "colorKey" = t."colorKey"
FROM "EventTemplate" t
WHERE e."templateId" = t.id AND t."colorKey" IS NOT NULL AND e."colorKey" IS DISTINCT FROM t."colorKey";
