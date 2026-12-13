-- Tema renungan (opsional per renungan). Aman dijalankan berulang.
CREATE TABLE IF NOT EXISTS "DevotionTheme" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "color" TEXT NOT NULL DEFAULT 'indigo',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "DevotionTheme_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "DevotionTheme_tenantId_idx" ON "DevotionTheme"("tenantId");
ALTER TABLE "Devotion" ADD COLUMN IF NOT EXISTS "themeId" TEXT;
CREATE INDEX IF NOT EXISTS "Devotion_themeId_idx" ON "Devotion"("themeId");
DO $$ BEGIN
  ALTER TABLE "Devotion" ADD CONSTRAINT "Devotion_themeId_fkey" FOREIGN KEY ("themeId") REFERENCES "DevotionTheme"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
