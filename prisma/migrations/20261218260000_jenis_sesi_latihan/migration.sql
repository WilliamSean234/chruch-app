-- Sesi latihan punya jenis: latihan biasa, gladi kotor, atau gladi bersih (gladi: semua petugas wajib ikut).
ALTER TABLE "RehearsalSession" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'LATIHAN';
