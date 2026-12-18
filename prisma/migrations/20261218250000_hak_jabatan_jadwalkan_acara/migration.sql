-- Hak jabatan baru: menjadwalkan acara dari template yang diurus kelompoknya. Yang diberi hak ini ditentukan kelompok sendiri.
ALTER TABLE "GroupPosition" ADD COLUMN "canScheduleEvents" BOOLEAN NOT NULL DEFAULT false;
UPDATE "GroupPosition" SET "canScheduleEvents" = true WHERE "name" = 'Pengelola Kelompok';
