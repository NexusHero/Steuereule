-- ADR-0122 rules 8 and 11, security review of #669.
--
-- 1. Push devices and web-push subscriptions are bound to the session that registered them. Revoking or deleting the
--    session (sign-out, "sign out everywhere", REQ-009, the sweep of ended sessions) deletes the row by cascade; the
--    reminder run skips and removes a row whose session expired. Expand-only: the column is nullable, so the previous
--    release keeps inserting during the rollout; its rows (session NULL) are never served and the next reminder run
--    removes them.
--    The rows stored so far cannot be tied to a session: they are deleted here. A native app registers its token again
--    on every start while signed in; a browser registers its subscription again when web push is switched on.
-- 2. A token or endpoint is unique per account, no longer across accounts: a registration never removes another
--    account's row (the cross-account handover under a system reason is gone). The old unique index is dropped after
--    the new one exists; the previous release's handover still works against it during the rollout.
-- 3. A refund or dispute a store (or Stripe) reports before the purchase reached us is kept by its transaction, so the
--    unlock row the purchase creates later starts withdrawn.

-- AlterTable
ALTER TABLE "PushGeraet" ADD COLUMN "sitzungId" TEXT;
ALTER TABLE "WebPushAbo" ADD COLUMN "sitzungId" TEXT;

-- The rows without a session: at this point every stored row.
DELETE FROM "PushGeraet" WHERE "sitzungId" IS NULL;
DELETE FROM "WebPushAbo" WHERE "sitzungId" IS NULL;

-- AddForeignKey
ALTER TABLE "PushGeraet" ADD CONSTRAINT "PushGeraet_sitzungId_fkey" FOREIGN KEY ("sitzungId") REFERENCES "Session"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WebPushAbo" ADD CONSTRAINT "WebPushAbo_sitzungId_fkey" FOREIGN KEY ("sitzungId") REFERENCES "Session"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateIndex
CREATE INDEX "PushGeraet_sitzungId_idx" ON "PushGeraet"("sitzungId");
CREATE INDEX "WebPushAbo_sitzungId_idx" ON "WebPushAbo"("sitzungId");
CREATE UNIQUE INDEX "PushGeraet_userId_tokenHash_key" ON "PushGeraet"("userId", "tokenHash");
CREATE UNIQUE INDEX "WebPushAbo_userId_endpointHash_key" ON "WebPushAbo"("userId", "endpointHash");

-- DropIndex
DROP INDEX "PushGeraet_tokenHash_key";
DROP INDEX "WebPushAbo_endpointHash_key";

-- CreateTable
CREATE TABLE "FreischaltungWiderruf" (
    "transaktion" TEXT NOT NULL,
    "erstattetAm" TIMESTAMP(3),
    "anfechtungen" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FreischaltungWiderruf_pkey" PRIMARY KEY ("transaktion")
);

-- P11: written and read by the payment paths only (webhook, store notification, verified purchase), like the unlock rows.
ALTER TABLE "FreischaltungWiderruf" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "FreischaltungWiderruf" FORCE ROW LEVEL SECURITY;
CREATE POLICY p11_system ON "FreischaltungWiderruf" FOR ALL TO PUBLIC
  USING ((SELECT app_rls.is_system()))
  WITH CHECK ((SELECT app_rls.is_system()));
