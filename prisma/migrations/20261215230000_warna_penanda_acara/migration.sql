-- Warna pilihan dan penanda tanggal untuk acara khusus di kalender (kosong = warna menurut jenis acara, tanpa penanda).
ALTER TABLE "Event" ADD COLUMN IF NOT EXISTS "colorKey" TEXT;
ALTER TABLE "Event" ADD COLUMN IF NOT EXISTS "marker" TEXT;
