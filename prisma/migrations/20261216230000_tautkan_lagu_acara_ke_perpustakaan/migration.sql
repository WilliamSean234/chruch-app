-- Lagu acara yang judulnya persis sama dengan lagu di perpustakaan ditautkan, supaya riwayat pemakaian (dipakai berapa kali, dijadwalkan kapan) tampil lagi.
-- Hanya lagu yang belum tertaut; medley satu judul dilewati. Kunci judul dihitung sama dengan aplikasi (huruf kecil, tanpa tanda baca dan spasi).
UPDATE "EventSong" es
SET "libraryId" = ls."id"
FROM "LibrarySong" ls
WHERE es."libraryId" IS NULL
  AND ls."tenantId" = es."tenantId"
  AND (es."medley" = false OR es."medleyGroup" IS NOT NULL)
  AND ls."titleKey" = regexp_replace(lower(es."title"), '[^a-z0-9]', '', 'g')
  AND regexp_replace(lower(es."title"), '[^a-z0-9]', '', 'g') <> '';
