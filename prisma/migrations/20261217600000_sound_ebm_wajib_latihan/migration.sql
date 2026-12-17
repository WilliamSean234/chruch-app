-- Saat latihan, Sound EBM biasanya wajib ikut, sedangkan posisi EBM lain (LCD, Lighting, Multimedia) tidak harus.
-- Posisi "Sound" di tim EBM tetap menjadi wajib latihan secara bawaan; template dan acara yang belum berlangsung ikut disesuaikan.
-- Penjadwal atau orang EBM tetap bisa mengubahnya per kursi.
UPDATE "Ministry" m SET "rehearsalRequiredDefault" = true
FROM "TeamType" t
WHERE m."teamTypeId" = t."id" AND t."eventId" IS NULL AND t."deletedAt" IS NULL AND t."name" ~* '\mebm\M'
  AND lower(trim(m."name")) ~ '^sound' AND m."deletedAt" IS NULL;

UPDATE "EventTemplateSlot" s SET "rehearsalRequired" = true
FROM "Ministry" m, "TeamType" t
WHERE s."ministryId" = m."id" AND m."teamTypeId" = t."id" AND t."eventId" IS NULL AND t."name" ~* '\mebm\M'
  AND lower(trim(m."name")) ~ '^sound' AND s."rehearsalRequired" = false;

UPDATE "EventAssignment" a SET "rehearsalRequired" = true
FROM "Ministry" m, "TeamType" t, "Event" e
WHERE a."ministryId" = m."id" AND m."teamTypeId" = t."id" AND t."eventId" IS NULL AND t."name" ~* '\mebm\M'
  AND lower(trim(m."name")) ~ '^sound' AND a."rehearsalRequired" = false
  AND e."id" = a."eventId" AND e."deletedAt" IS NULL AND e."kind" = 'IBADAH' AND e."isOnline" = false
  AND e."status" <> 'CANCELLED' AND e."startsAt" > now();
