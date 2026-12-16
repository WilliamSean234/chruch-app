-- Usulan daftar lagu dari Liturgos/WL: disetujui Penjadwal dulu sebelum terbit ke pelayan
ALTER TABLE "Tenant" ADD COLUMN "setlistReminderDays" INTEGER;

CREATE TABLE "SetlistProposal" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "songs" JSONB NOT NULL,
    "reviewNote" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "editedById" TEXT,
    "editedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "submittedById" TEXT,
    "submittedAt" TIMESTAMPTZ(3),
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMPTZ(3),

    CONSTRAINT "SetlistProposal_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SetlistProposal_eventId_key" ON "SetlistProposal"("eventId");
CREATE INDEX "SetlistProposal_tenantId_status_idx" ON "SetlistProposal"("tenantId", "status");
ALTER TABLE "SetlistProposal" ADD CONSTRAINT "SetlistProposal_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;
