-- Penjadwal dan Superadmin bisa mengatur batas "beban tinggi" di statistik beban pelayan. Kosong = angka bawaan (3 ibadah dan 1,5 kali rata-rata).
ALTER TABLE "Tenant" ADD COLUMN IF NOT EXISTS "loadHeavyMin" INTEGER;
ALTER TABLE "Tenant" ADD COLUMN IF NOT EXISTS "loadHeavyFactor" DOUBLE PRECISION;
