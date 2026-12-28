-- Petugas terbit per kelompok (TKI dan EBM), terpisah dari status acara; jawaban bersedia petugas saat masih draf.
ALTER TABLE "Event" ADD COLUMN "staffTkiAt" TIMESTAMPTZ(3), ADD COLUMN "staffEbmAt" TIMESTAMPTZ(3);
-- Acara yang sudah terbit: petugas kedua kelompok ikut terbit supaya jadwal pelayan tidak hilang.
UPDATE "Event" SET "staffTkiAt" = COALESCE("publishedAt", NOW()), "staffEbmAt" = COALESCE("publishedAt", NOW()) WHERE "status" = 'PUBLISHED';
ALTER TABLE "EventAssignment" ADD COLUMN "response" TEXT, ADD COLUMN "respondedAt" TIMESTAMPTZ(3);
