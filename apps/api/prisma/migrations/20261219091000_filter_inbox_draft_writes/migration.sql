-- Match listReceiptDrafts. Metadata is encrypted, so filtering on its contents
-- belongs to the reader. Updates can enter or leave the set of draft candidates.
DROP TRIGGER inbox_draft ON "BeraterNachricht";

CREATE TRIGGER inbox_draft_insert AFTER INSERT ON "BeraterNachricht"
  FOR EACH ROW WHEN (NEW.rolle = 'assistant' AND NEW."metaDaten" IS NOT NULL)
  EXECUTE FUNCTION invalidate_receipt_inbox();

CREATE TRIGGER inbox_draft_delete AFTER DELETE ON "BeraterNachricht"
  FOR EACH ROW WHEN (OLD.rolle = 'assistant' AND OLD."metaDaten" IS NOT NULL)
  EXECUTE FUNCTION invalidate_receipt_inbox();

CREATE TRIGGER inbox_draft_update AFTER UPDATE OF "userId", "steuerjahr", "rolle", "metaDaten" ON "BeraterNachricht"
  FOR EACH ROW WHEN (
    ((OLD.rolle = 'assistant' AND OLD."metaDaten" IS NOT NULL)
      OR (NEW.rolle = 'assistant' AND NEW."metaDaten" IS NOT NULL))
    AND (OLD."userId" IS DISTINCT FROM NEW."userId"
      OR OLD.steuerjahr IS DISTINCT FROM NEW.steuerjahr
      OR OLD.rolle IS DISTINCT FROM NEW.rolle
      OR OLD."metaDaten" IS DISTINCT FROM NEW."metaDaten")
  ) EXECUTE FUNCTION invalidate_receipt_inbox();
