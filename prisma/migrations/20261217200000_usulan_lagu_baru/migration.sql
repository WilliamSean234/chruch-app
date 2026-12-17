-- Usulan lagu baru / versi arrangement baru dari Liturgos/WL: tampil di perpustakaan sebagai "Usulan" sampai Penjadwal menyetujuinya.
ALTER TABLE "LibrarySong" ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'APPROVED';
ALTER TABLE "LibrarySong" ADD COLUMN IF NOT EXISTS "proposalEventId" TEXT;
ALTER TABLE "LibrarySong" ADD COLUMN IF NOT EXISTS "proposedById" TEXT;
ALTER TABLE "LibrarySong" ADD COLUMN IF NOT EXISTS "proposedAt" TIMESTAMPTZ(3);
CREATE INDEX IF NOT EXISTS "LibrarySong_tenantId_status_idx" ON "LibrarySong"("tenantId", "status");
