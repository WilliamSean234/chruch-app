-- Bagian opsional renungan untuk mode baca: refleksi, doa, dan kalimat "Bagikan imanmu". Aman dijalankan berulang.
ALTER TABLE "Devotion" ADD COLUMN IF NOT EXISTS "reflection" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Devotion" ADD COLUMN IF NOT EXISTS "prayer" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Devotion" ADD COLUMN IF NOT EXISTS "shareLine" TEXT NOT NULL DEFAULT '';
