-- Alert untuk semua jenis jadwal (ibadah, latihan, rapat, komunitas) dan pilihan waktu baru (30 menit sampai 1 minggu).
ALTER TABLE "ServiceAlert" RENAME COLUMN "eventId" TO "targetId";
ALTER TABLE "ServiceAlert" ADD COLUMN IF NOT EXISTS "kind" TEXT NOT NULL DEFAULT 'SERVICE';

-- pilihan waktu lama (saat mulai, 5, 10, 15 menit) sudah tidak ada
DELETE FROM "ServiceAlert" WHERE "minutesBefore" NOT IN (30, 60, 120, 1440, 2880, 10080);

DROP INDEX IF EXISTS "ServiceAlert_personId_eventId_slot_key";
DROP INDEX IF EXISTS "ServiceAlert_eventId_idx";
CREATE UNIQUE INDEX IF NOT EXISTS "ServiceAlert_personId_kind_targetId_slot_key" ON "ServiceAlert"("personId", "kind", "targetId", "slot");
CREATE INDEX IF NOT EXISTS "ServiceAlert_targetId_idx" ON "ServiceAlert"("targetId");
