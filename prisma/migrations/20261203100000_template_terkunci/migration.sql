-- Superadmin bisa mengunci template acara: yang terkunci tidak bisa diubah atau dihapus oleh siapa pun sampai kuncinya dibuka.
ALTER TABLE "EventTemplate" ADD COLUMN IF NOT EXISTS "locked" BOOLEAN NOT NULL DEFAULT false;
-- Template bawaan yang sudah ada dikunci dari awal (Ibadah Minggu 1 dan 2, Fellowship, Mandarin).
UPDATE "EventTemplate" SET "locked" = true
WHERE "deletedAt" IS NULL AND (
  "name" ~* '^ibadah\s+minggu' OR "name" ~* 'fellowship' OR "name" ~* 'mandarin'
);
