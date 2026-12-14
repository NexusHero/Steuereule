-- The token changes in the same transaction as the underlying write. A missing
-- token is a cache miss, including after the anchor was deleted or during rollout.
CREATE TABLE "BelegIndexStand" (
  "userId" TEXT PRIMARY KEY,
  "anchorId" TEXT NOT NULL REFERENCES "Beleg"(id) ON DELETE CASCADE ON UPDATE CASCADE,
  revision UUID NOT NULL
);
CREATE UNIQUE INDEX "BelegIndexStand_anchorId_key" ON "BelegIndexStand" ("anchorId");

INSERT INTO "BelegIndexStand" ("userId", "anchorId", revision)
SELECT "userId", min(id), gen_random_uuid() FROM "Beleg" GROUP BY "userId";

ALTER TABLE "BelegIndexStand" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "BelegIndexStand" FORCE ROW LEVEL SECURITY;
CREATE POLICY p11_owner ON "BelegIndexStand" FOR ALL TO PUBLIC
  USING ("userId" = ANY ((SELECT app_rls.visible_owners())::text[]) OR app_rls.is_shadow_of_user("userId") OR (SELECT app_rls.is_system()))
  WITH CHECK ("userId" = ANY ((SELECT app_rls.visible_owners())::text[]) OR app_rls.is_shadow_of_user("userId") OR (SELECT app_rls.is_system()));

CREATE FUNCTION invalidate_receipt_inbox() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    UPDATE "BelegIndexStand" SET revision = gen_random_uuid() WHERE "userId" = OLD."userId";
    RETURN NULL;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW."userId" IS DISTINCT FROM OLD."userId" THEN
    DELETE FROM "BelegIndexStand" WHERE "userId" = OLD."userId";
  END IF;
  IF TG_TABLE_NAME = 'Beleg' THEN
    INSERT INTO "BelegIndexStand" ("userId", "anchorId", revision)
      VALUES (NEW."userId", NEW.id, gen_random_uuid())
      ON CONFLICT ("userId") DO UPDATE SET revision = EXCLUDED.revision;
  ELSE
    UPDATE "BelegIndexStand" SET revision = gen_random_uuid() WHERE "userId" = NEW."userId";
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER inbox_receipt AFTER INSERT OR UPDATE OR DELETE ON "Beleg"
  FOR EACH ROW EXECUTE FUNCTION invalidate_receipt_inbox();
CREATE TRIGGER inbox_file AFTER INSERT OR UPDATE OR DELETE ON "BelegDatei"
  FOR EACH ROW EXECUTE FUNCTION invalidate_receipt_inbox();
CREATE TRIGGER inbox_draft AFTER INSERT OR UPDATE OF "userId", "steuerjahr", "rolle", "metaDaten" OR DELETE ON "BeraterNachricht"
  FOR EACH ROW EXECUTE FUNCTION invalidate_receipt_inbox();
