-- Renungan + role Penulis Renungan (izin devotion.write). Aman dijalankan berulang.
CREATE TABLE IF NOT EXISTS "Devotion" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "verseText" TEXT NOT NULL DEFAULT '',
    "body" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "publishAt" TIMESTAMPTZ(3),
    "notify" BOOLEAN NOT NULL DEFAULT true,
    "notifiedAt" TIMESTAMPTZ(3),
    "authorId" TEXT,
    "authorName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    CONSTRAINT "Devotion_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "Devotion_tenantId_status_publishAt_idx" ON "Devotion"("tenantId", "status", "publishAt");

CREATE TABLE IF NOT EXISTS "DevotionRead" (
    "devotionId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "readAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DevotionRead_pkey" PRIMARY KEY ("devotionId", "userId")
);
CREATE INDEX IF NOT EXISTS "DevotionRead_userId_idx" ON "DevotionRead"("userId");
DO $$ BEGIN
  ALTER TABLE "DevotionRead" ADD CONSTRAINT "DevotionRead_devotionId_fkey" FOREIGN KEY ("devotionId") REFERENCES "Devotion"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

INSERT INTO "Permission" ("id", "code")
SELECT gen_random_uuid()::text, 'devotion.write'
WHERE NOT EXISTS (SELECT 1 FROM "Permission" WHERE "code" = 'devotion.write');

INSERT INTO "Role" ("id", "tenantId", "code", "name", "isSuperadmin")
SELECT gen_random_uuid()::text, t."tenantId", 'PENULIS_RENUNGAN', 'Penulis Renungan', false
FROM (SELECT DISTINCT "tenantId" FROM "Role") t
WHERE NOT EXISTS (SELECT 1 FROM "Role" r WHERE r."tenantId" = t."tenantId" AND r."code" = 'PENULIS_RENUNGAN');

-- Penulis Renungan: devotion.write + izin dasar. Superadmin menerima devotion.write juga.
INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT r."id", p."id"
FROM "Role" r
JOIN "Permission" p ON (
  (r."code" = 'PENULIS_RENUNGAN' AND p."code" IN ('devotion.write', 'calendar.read', 'schedule.read-own'))
  OR (r."code" = 'SUPERADMIN' AND p."code" = 'devotion.write')
)
ON CONFLICT DO NOTHING;
