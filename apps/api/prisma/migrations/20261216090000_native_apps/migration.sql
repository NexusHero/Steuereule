-- ADR-0122: native apps. Push devices and web-push subscriptions (the channels `push` and `web-push` of the reminders) and the purchase intents of the in-app
-- purchase. Expand-only, three new tables; the unlock table only gets a documented value format, no column changes.
-- CreateTable
CREATE TABLE "PushGeraet" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "plattform" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "tokenHash" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "zuletztGesehenAm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PushGeraet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WebPushAbo" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "endpoint" TEXT NOT NULL,
    "endpointHash" TEXT,
    "p256dh" TEXT NOT NULL,
    "auth" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "zuletztGesehenAm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WebPushAbo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StoreKaufabsicht" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "steuerjahr" INTEGER NOT NULL,
    "stufe" TEXT NOT NULL,
    "transaktion" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StoreKaufabsicht_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PushGeraet_tokenHash_key" ON "PushGeraet"("tokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "WebPushAbo_endpointHash_key" ON "WebPushAbo"("endpointHash");

-- CreateIndex
CREATE INDEX "WebPushAbo_userId_idx" ON "WebPushAbo"("userId");

-- CreateIndex
CREATE INDEX "PushGeraet_userId_idx" ON "PushGeraet"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "StoreKaufabsicht_transaktion_key" ON "StoreKaufabsicht"("transaktion");

-- CreateIndex
CREATE INDEX "StoreKaufabsicht_userId_steuerjahr_idx" ON "StoreKaufabsicht"("userId", "steuerjahr");


-- P11 row-level security. A device is the account's own and nobody else's, not even a partner's: only the person and
-- the system paths (the reminder run, the takeover of a token a device held under another account). The purchase
-- intent carries a tax year, so it follows the condition of the other year tables (Person B only for an agreed year).
ALTER TABLE "PushGeraet" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PushGeraet" FORCE ROW LEVEL SECURITY;
CREATE POLICY p11_owner ON "PushGeraet" FOR ALL TO PUBLIC
  USING ("userId" = (SELECT app_rls.user_id()) OR (SELECT app_rls.is_system()))
  WITH CHECK ("userId" = (SELECT app_rls.user_id()) OR (SELECT app_rls.is_system()));

ALTER TABLE "WebPushAbo" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "WebPushAbo" FORCE ROW LEVEL SECURITY;
CREATE POLICY p11_owner ON "WebPushAbo" FOR ALL TO PUBLIC
  USING ("userId" = (SELECT app_rls.user_id()) OR (SELECT app_rls.is_system()))
  WITH CHECK ("userId" = (SELECT app_rls.user_id()) OR (SELECT app_rls.is_system()));

ALTER TABLE "StoreKaufabsicht" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "StoreKaufabsicht" FORCE ROW LEVEL SECURITY;
CREATE POLICY p11_owner ON "StoreKaufabsicht" FOR ALL TO PUBLIC
  USING ("userId" = ANY ((SELECT app_rls.all_year_owners())::text[]) OR ("userId" || ':' || "steuerjahr") = ANY ((SELECT app_rls.agreed_partner_years())::text[]) OR app_rls.is_shadow_of_user("userId") OR (SELECT app_rls.is_system()))
  WITH CHECK ("userId" = ANY ((SELECT app_rls.all_year_owners())::text[]) OR ("userId" || ':' || "steuerjahr") = ANY ((SELECT app_rls.agreed_partner_years())::text[]) OR app_rls.is_shadow_of_user("userId") OR (SELECT app_rls.is_system()));
