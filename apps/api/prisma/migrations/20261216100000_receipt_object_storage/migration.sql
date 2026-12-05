-- ADR-0123 (#387): the receipt ciphertext moves from the database into the object store. Nothing is live yet,
-- so the stored files are not carried over: their rows go, the receipts stay and answer "Datei fehlt"
-- (BELEG_DATEI_NOT_FOUND) for the file.
-- contract: no environment runs a release that reads "verschluesselteDaten" (staging and production are not deployed
-- yet, infra/README.md), so no earlier revision meets the dropped column or the new NOT NULL key; decided with ADR-0123.
-- No table references BelegDatei, so TRUNCATE empties it alone; the new key column is NOT NULL without a default.
TRUNCATE TABLE "BelegDatei";

-- AlterTable
ALTER TABLE "BelegDatei" DROP COLUMN "verschluesselteDaten",
ADD COLUMN     "objektSchluessel" TEXT NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "BelegDatei_objektSchluessel_key" ON "BelegDatei"("objektSchluessel");
