-- Pilihan jawaban refleksi dan jawaban pembaca. Aman dijalankan berulang.
ALTER TABLE "Devotion" ADD COLUMN IF NOT EXISTS "reflectionOptions" TEXT[] DEFAULT ARRAY[]::TEXT[];
CREATE TABLE IF NOT EXISTS "DevotionAnswer" (
    "devotionId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "choice" TEXT NOT NULL DEFAULT '',
    "text" TEXT NOT NULL DEFAULT '',
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DevotionAnswer_pkey" PRIMARY KEY ("devotionId","userId")
);
CREATE INDEX IF NOT EXISTS "DevotionAnswer_userId_idx" ON "DevotionAnswer"("userId");
DO $$ BEGIN
  ALTER TABLE "DevotionAnswer" ADD CONSTRAINT "DevotionAnswer_devotionId_fkey" FOREIGN KEY ("devotionId") REFERENCES "Devotion"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
