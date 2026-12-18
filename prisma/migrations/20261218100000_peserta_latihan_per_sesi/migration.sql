-- Peserta wajib latihan diatur per sesi: daftar kursi (EventAssignment) yang wajib hadir di sesi itu.
ALTER TABLE "RehearsalSession" ADD COLUMN "participantIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

-- Isi awal = perilaku lama: kursi wajib latihan pada tim yang ikut sesi (tim kosong = semua tim).
UPDATE "RehearsalSession" r SET "participantIds" = COALESCE((
  SELECT array_agg(a."id") FROM "EventAssignment" a
  WHERE a."eventId" = r."eventId" AND a."rehearsalRequired" = true
    AND (cardinality(r."teamTypeIds") = 0 OR a."teamTypeId" = ANY (r."teamTypeIds"))
), ARRAY[]::TEXT[]);
