-- Ritme pelayanan, saat latihan ikut dihitung: batas jumlah hari ke gereja (ibadah atau latihan) dalam 7 hari. Kosong = angka bawaan (4 = sedang, 5 = tinggi).
ALTER TABLE "Tenant" ADD COLUMN IF NOT EXISTS "loadBusyVisits" INTEGER;
ALTER TABLE "Tenant" ADD COLUMN IF NOT EXISTS "loadHighVisits" INTEGER;
