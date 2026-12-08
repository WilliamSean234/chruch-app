-- Peminjaman ruangan + role Admin Ruangan (izin room.loan). Aman dijalankan berulang.
CREATE TABLE IF NOT EXISTS "RoomLoan" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "endsAt" TIMESTAMPTZ(3) NOT NULL,
    "borrowerPersonId" TEXT,
    "borrowerName" TEXT NOT NULL,
    "groupName" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "RoomLoan_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "RoomLoan_tenantId_roomId_startsAt_idx" ON "RoomLoan"("tenantId", "roomId", "startsAt");

INSERT INTO "Permission" ("id", "code")
SELECT gen_random_uuid()::text, 'room.loan'
WHERE NOT EXISTS (SELECT 1 FROM "Permission" WHERE "code" = 'room.loan');

INSERT INTO "Role" ("id", "tenantId", "code", "name", "isSuperadmin")
SELECT gen_random_uuid()::text, t."tenantId", 'ADMIN_RUANGAN', 'Admin Ruangan', false
FROM (SELECT DISTINCT "tenantId" FROM "Role") t
WHERE NOT EXISTS (SELECT 1 FROM "Role" r WHERE r."tenantId" = t."tenantId" AND r."code" = 'ADMIN_RUANGAN');

-- Admin Ruangan: room.loan + izin dasar (kalender dan jadwal sendiri), tidak ada yang lain. Superadmin menerima room.loan juga.
INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT r."id", p."id"
FROM "Role" r
JOIN "Permission" p ON (
  (r."code" = 'ADMIN_RUANGAN' AND p."code" IN ('room.loan', 'calendar.read', 'schedule.read-own'))
  OR (r."code" = 'SUPERADMIN' AND p."code" = 'room.loan')
)
ON CONFLICT DO NOTHING;
