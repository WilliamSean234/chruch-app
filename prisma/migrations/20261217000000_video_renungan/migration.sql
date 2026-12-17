-- Video pendamping renungan (opsional): tautan dan penjelasan singkat.
ALTER TABLE "Devotion" ADD COLUMN IF NOT EXISTS "videoUrl" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Devotion" ADD COLUMN IF NOT EXISTS "videoNote" TEXT NOT NULL DEFAULT '';
