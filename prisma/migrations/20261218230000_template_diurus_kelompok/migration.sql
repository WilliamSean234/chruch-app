-- Acara dari satu template bisa diurus satu kelompok (akses penuh); Penjadwal hanya melihat kecuali diizinkan.
ALTER TABLE "EventTemplate" ADD COLUMN "ownerGroupId" TEXT;
ALTER TABLE "EventTemplate" ADD COLUMN "schedulerCanEdit" BOOLEAN NOT NULL DEFAULT false;
