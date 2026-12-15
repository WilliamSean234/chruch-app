-- Tim tambahan khusus satu acara (mis. Drama, Solo Performance di Natal): baris TeamType dengan eventId terisi.
ALTER TABLE "TeamType" ADD COLUMN "eventId" TEXT;

DROP INDEX "TeamType_tenantId_name_key";
CREATE UNIQUE INDEX "TeamType_tenantId_name_eventId_key" ON "TeamType"("tenantId", "name", "eventId");
-- NULL dianggap berbeda di Postgres, jadi nama tim tetap dijaga unik lewat indeks sebagian ini.
CREATE UNIQUE INDEX "TeamType_tenantId_name_master_key" ON "TeamType"("tenantId", "name") WHERE "eventId" IS NULL;
CREATE INDEX "TeamType_eventId_idx" ON "TeamType"("eventId");
