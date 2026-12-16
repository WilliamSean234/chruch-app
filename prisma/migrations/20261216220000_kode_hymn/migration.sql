-- Kode hymn (mis. "KPPK 326") dipisah dari judul lagu; hanya untuk kategori HYMN dan opsional.
ALTER TABLE "EventSong" ADD COLUMN "hymnCode" TEXT;
ALTER TABLE "LibrarySong" ADD COLUMN "hymnCode" TEXT;

-- Lagu Hymn yang judulnya masih diawali kode ("KPPK 326 - Judul", "PKJ 14 Judul") dipecah: kode ke kolom baru, judul tanpa kode.
UPDATE "EventSong" e
SET "hymnCode" = upper(x.m[1]) || ' ' || upper(x.m[2]), "title" = btrim(x.m[3])
FROM (
  SELECT "id", regexp_match(btrim("title"), '^(KPPK|PKJ|NKB|KJ|NR|IJK)\s*\.?\s*(\d{1,4}[A-Za-z]?)\s*(?:[-–—:.)]\s*|\s+)(\S.*)$', 'i') AS m
  FROM "EventSong" WHERE "category" = 'HYMN' AND "hymnCode" IS NULL
) x
WHERE e."id" = x."id" AND x.m IS NOT NULL;

-- Di perpustakaan, kunci judul (titleKey) ikut tanpa kode. Lagu yang judul barunya akan bentrok dengan lagu lain dibiarkan seperti semula.
UPDATE "LibrarySong" l
SET "hymnCode" = upper(x.m[1]) || ' ' || upper(x.m[2]), "title" = btrim(x.m[3]),
    "titleKey" = substr(l."titleKey", length(x.m[1] || x.m[2]) + 1)
FROM (
  SELECT "id", regexp_match(btrim("title"), '^(KPPK|PKJ|NKB|KJ|NR|IJK)\s*\.?\s*(\d{1,4}[A-Za-z]?)\s*(?:[-–—:.)]\s*|\s+)(\S.*)$', 'i') AS m
  FROM "LibrarySong" WHERE "category" = 'HYMN' AND "hymnCode" IS NULL
) x
WHERE l."id" = x."id" AND x.m IS NOT NULL
  AND lower(left(l."titleKey", length(x.m[1] || x.m[2]))) = lower(x.m[1] || x.m[2])
  AND length(l."titleKey") > length(x.m[1] || x.m[2])
  AND NOT EXISTS (
    SELECT 1 FROM "LibrarySong" o
    WHERE o."tenantId" = l."tenantId" AND o."id" <> l."id"
      AND o."titleKey" = substr(l."titleKey", length(x.m[1] || x.m[2]) + 1)
  );
