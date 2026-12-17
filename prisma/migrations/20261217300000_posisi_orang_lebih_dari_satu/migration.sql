-- Satu orang boleh punya lebih dari satu posisi di gereja (mis. Pembina dan Hamba Tuhan). Posisi utama tetap di "Person"."positionId".
CREATE TABLE IF NOT EXISTS "PersonExtraPosition" (
  "personId" TEXT NOT NULL,
  "positionId" TEXT NOT NULL,
  CONSTRAINT "PersonExtraPosition_pkey" PRIMARY KEY ("personId", "positionId")
);
CREATE INDEX IF NOT EXISTS "PersonExtraPosition_positionId_idx" ON "PersonExtraPosition"("positionId");
DO $$ BEGIN
  ALTER TABLE "PersonExtraPosition" ADD CONSTRAINT "PersonExtraPosition_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "PersonExtraPosition" ADD CONSTRAINT "PersonExtraPosition_positionId_fkey" FOREIGN KEY ("positionId") REFERENCES "PersonPosition"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
