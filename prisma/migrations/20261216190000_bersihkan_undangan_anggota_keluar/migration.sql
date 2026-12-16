-- Anggota yang sudah keluar dari kelompok tidak lagi tercatat sebagai peserta rapat kelompok itu yang belum selesai.
-- Hanya membersihkan sisa lama (sebelum pencabutan akses dibuat lengkap); kehadiran yang sudah tercatat (PRESENT) dan rapat yang sudah lewat tidak disentuh.
DELETE FROM "MeetingParticipant" mp
USING "Event" e, "GroupMember" gm
WHERE mp."eventId" = e."id"
  AND e."groupId" = gm."groupId"
  AND mp."personId" = gm."personId"
  AND gm."leftAt" IS NOT NULL
  AND mp."status" <> 'PRESENT'
  AND e."kind" = 'RAPAT'
  AND e."deletedAt" IS NULL
  AND e."status" <> 'CANCELLED'
  AND e."endsAt" > now();
