-- Tim panitia (acara khusus): anggotanya yang bertugas di sebuah acara otomatis jadi penjadwal khusus acara itu.
ALTER TABLE "TeamType" ADD COLUMN IF NOT EXISTS "isCommittee" BOOLEAN NOT NULL DEFAULT false;

-- Tim "Panitia" bawaan (hanya bila belum ada tim bernama itu); Superadmin bisa menambah posisi atau tim panitia lain di Pelayanan.
INSERT INTO "TeamType" ("id", "tenantId", "name", "isCore", "sortOrder", "isCommittee")
SELECT gen_random_uuid()::text, t."id", 'Panitia', false, 90, true
FROM "Tenant" t
WHERE NOT EXISTS (SELECT 1 FROM "TeamType" x WHERE x."tenantId" = t."id" AND x."name" = 'Panitia' AND x."eventId" IS NULL);

INSERT INTO "Ministry" ("id", "tenantId", "teamTypeId", "name", "sortOrder")
SELECT gen_random_uuid()::text, tt."tenantId", tt."id", m.name, m.ord
FROM "TeamType" tt
CROSS JOIN (VALUES ('Ketua', 1), ('Wakil ketua', 2), ('Sekretaris', 3), ('Bendahara', 4), ('Anggota', 5)) AS m(name, ord)
WHERE tt."name" = 'Panitia' AND tt."eventId" IS NULL AND tt."isCommittee" = true
  AND NOT EXISTS (SELECT 1 FROM "Ministry" x WHERE x."tenantId" = tt."tenantId" AND x."teamTypeId" = tt."id" AND x."name" = m.name);
