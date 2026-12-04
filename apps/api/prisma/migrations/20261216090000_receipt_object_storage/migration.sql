-- ADR-0123 (#387): the receipt ciphertext moves from the database into the object store. Nothing is live yet,
-- so the stored files are not carried over: their rows go, the receipts stay and answer "Datei fehlt"
-- (BELEG_DATEI_NOT_FOUND) for the file.
DELETE FROM "BelegDatei";

-- AlterTable
ALTER TABLE "BelegDatei" DROP COLUMN "verschluesselteDaten",
ADD COLUMN     "objektSchluessel" TEXT NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "BelegDatei_objektSchluessel_key" ON "BelegDatei"("objektSchluessel");
