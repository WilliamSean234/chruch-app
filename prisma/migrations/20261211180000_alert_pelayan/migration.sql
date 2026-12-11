-- Alert pribadi pelayan untuk acara di jadwalnya sendiri.
CREATE TABLE IF NOT EXISTS "ServiceAlert" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "slot" INTEGER NOT NULL,
    "minutesBefore" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ServiceAlert_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ServiceAlert_personId_eventId_slot_key" ON "ServiceAlert"("personId", "eventId", "slot");
CREATE INDEX IF NOT EXISTS "ServiceAlert_eventId_idx" ON "ServiceAlert"("eventId");
CREATE INDEX IF NOT EXISTS "ServiceAlert_tenantId_personId_idx" ON "ServiceAlert"("tenantId", "personId");
