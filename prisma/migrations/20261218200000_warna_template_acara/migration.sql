-- Warna acara bisa dipilih di template (preset atau warna bebas #RRGGBB); jadwal dari template mewarisinya.
ALTER TABLE "EventTemplate" ADD COLUMN "colorKey" TEXT;
