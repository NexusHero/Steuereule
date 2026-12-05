-- ADR-0123 §5: where the next run of the orphan sweep of the receipt bucket starts. One row per sweep, a few
-- characters of an object key (never a whole key, so it names no user); kept here because a Cloud Run instance
-- that scales to zero forgets it. Expand-only: one new table.
-- CreateTable
CREATE TABLE "BelegObjektSweep" (
    "id" TEXT NOT NULL,
    "weiterAb" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BelegObjektSweep_pkey" PRIMARY KEY ("id")
);
