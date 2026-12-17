-- Tim tambahan khusus acara bernama "Panitia" (dibuat sebelum ada tim panitia tetap) digabung ke tim panitia tetap,
-- supaya tidak dobel dan anggotanya ikut mendapat akses penjadwal di acaranya. Kursi, permintaan pengganti, dan sesi latihannya ikut dipindah.
DO $$
DECLARE
  e RECORD; f RECORD; m RECORD;
  fm TEXT; left_over INT;
BEGIN
  FOR e IN SELECT * FROM "TeamType" WHERE "eventId" IS NOT NULL AND "deletedAt" IS NULL AND lower(trim("name")) = 'panitia' LOOP
    SELECT * INTO f FROM "TeamType"
      WHERE "tenantId" = e."tenantId" AND "eventId" IS NULL AND "isCommittee" = true AND "deletedAt" IS NULL
      ORDER BY ("name" = 'Panitia') DESC, "sortOrder" ASC LIMIT 1;
    CONTINUE WHEN f."id" IS NULL;

    FOR m IN SELECT * FROM "Ministry" WHERE "teamTypeId" = e."id" LOOP
      SELECT "id" INTO fm FROM "Ministry" WHERE "tenantId" = e."tenantId" AND "teamTypeId" = f."id" AND "name" = m."name";
      IF fm IS NULL THEN
        fm := gen_random_uuid()::text;
        INSERT INTO "Ministry" ("id", "tenantId", "teamTypeId", "name", "rehearsalRequiredDefault", "sortOrder")
        VALUES (fm, e."tenantId", f."id", m."name", m."rehearsalRequiredDefault", m."sortOrder" + 10);
      ELSE
        UPDATE "Ministry" SET "deletedAt" = NULL WHERE "id" = fm;
      END IF;

      UPDATE "EventAssignment" a SET "teamTypeId" = f."id", "ministryId" = fm
      WHERE a."ministryId" = m."id"
        AND NOT EXISTS (SELECT 1 FROM "EventAssignment" b WHERE b."eventId" = a."eventId" AND b."ministryId" = fm AND b."slotNo" = a."slotNo");
      UPDATE "SwapRequest" SET "teamTypeId" = f."id", "ministryId" = fm WHERE "ministryId" = m."id";
    END LOOP;

    INSERT INTO "EventTeam" ("id", "eventId", "teamTypeId") VALUES (gen_random_uuid()::text, e."eventId", f."id") ON CONFLICT ("eventId", "teamTypeId") DO NOTHING;
    UPDATE "RehearsalSession" SET "teamTypeIds" = array_replace("teamTypeIds", e."id", f."id") WHERE "eventId" = e."eventId" AND e."id" = ANY ("teamTypeIds");

    SELECT count(*) INTO left_over FROM "EventAssignment" WHERE "ministryId" IN (SELECT "id" FROM "Ministry" WHERE "teamTypeId" = e."id");
    IF left_over = 0 THEN
      DELETE FROM "EventTeam" WHERE "eventId" = e."eventId" AND "teamTypeId" = e."id";
      UPDATE "Ministry" SET "deletedAt" = now() WHERE "teamTypeId" = e."id";
      UPDATE "TeamType" SET "deletedAt" = now() WHERE "id" = e."id";
    END IF;
  END LOOP;
END $$;
