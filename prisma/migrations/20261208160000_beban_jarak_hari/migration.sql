-- Tingkat beban pelayan kini menurut jarak hari antar tugas (bawaan 7 hari = tinggi, 14 hari = sedang), bukan rata-rata.
-- Kolom batas lama (jumlah ibadah dan kelipatan rata-rata) diganti dua kolom hari. Kosong = angka bawaan.
ALTER TABLE "Tenant" ADD COLUMN IF NOT EXISTS "loadHighDays" INTEGER;
ALTER TABLE "Tenant" ADD COLUMN IF NOT EXISTS "loadMediumDays" INTEGER;
ALTER TABLE "Tenant" DROP COLUMN IF EXISTS "loadHeavyMin";
ALTER TABLE "Tenant" DROP COLUMN IF EXISTS "loadHeavyFactor";
