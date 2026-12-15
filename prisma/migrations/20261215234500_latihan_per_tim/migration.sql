-- Latihan bisa untuk semua tim (kosong) atau beberapa tim saja, dan punya catatan hasil latihan.
ALTER TABLE "RehearsalSession" ADD COLUMN IF NOT EXISTS "teamTypeIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "RehearsalSession" ADD COLUMN IF NOT EXISTS "resultNote" TEXT;
ALTER TABLE "RehearsalSession" ADD COLUMN IF NOT EXISTS "resultNoteById" TEXT;
ALTER TABLE "RehearsalSession" ADD COLUMN IF NOT EXISTS "resultNoteAt" TIMESTAMPTZ(3);
