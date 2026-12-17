-- Acara di luar gedung gereja: tempatnya disimpan sebagai "ruangan" bertanda isExternal (tanpa pemesanan, tidak ikut daftar ruangan gereja).
ALTER TABLE "Room" ADD COLUMN IF NOT EXISTS "isExternal" BOOLEAN NOT NULL DEFAULT false;
