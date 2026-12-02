-- The partner invitation code is stored as its SHA-256 only (audit 2026-12-02). Expand step: a new nullable
-- column; the plain column stays (the previous revision still reads it during a rolling deploy) and is dropped
-- by a later contract migration.
ALTER TABLE "SteuerjahrKopplung" ADD COLUMN "einladungsCodeHash" TEXT;

CREATE UNIQUE INDEX "SteuerjahrKopplung_einladungsCodeHash_key" ON "SteuerjahrKopplung"("einladungsCodeHash");

-- A pending invitation keeps working: its hash is computed from the code the holder was given (the same
-- normalisation as the application: trimmed, upper case), then the plain code is erased.
UPDATE "SteuerjahrKopplung"
SET "einladungsCodeHash" = encode(sha256(convert_to(upper(btrim("einladungsCode")), 'UTF8')), 'hex'),
    "einladungsCode" = NULL
WHERE "einladungsCode" IS NOT NULL;
