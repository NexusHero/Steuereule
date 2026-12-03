-- ADR-0121: the Belegabruf. The account's authorisation (one row per account) and the reports read from the tax
-- office. Expand-only, two new tables.
-- CreateTable
CREATE TABLE "BelegabrufBerechtigung" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "beantragtAm" TEXT,
    "abrufcode" TEXT,
    "aktiviertAm" TIMESTAMP(3),
    "letzterAbrufAm" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BelegabrufBerechtigung_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BelegabrufMeldung" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "steuerjahr" INTEGER NOT NULL,
    "meldungsId" TEXT NOT NULL,
    "art" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "inhalt" TEXT NOT NULL,
    "abgerufenAm" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BelegabrufMeldung_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BelegabrufBerechtigung_userId_key" ON "BelegabrufBerechtigung"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "BelegabrufMeldung_userId_meldungsId_key" ON "BelegabrufMeldung"("userId", "meldungsId");

-- CreateIndex
CREATE INDEX "BelegabrufMeldung_userId_steuerjahr_idx" ON "BelegabrufMeldung"("userId", "steuerjahr");


-- P11 row-level security, the shapes of the neighbouring tables: the authorisation like the reminder consent, the
-- reports of a tax year like TaxYear (Person A reaches Person B only for an agreed year).
ALTER TABLE "BelegabrufBerechtigung" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "BelegabrufBerechtigung" FORCE ROW LEVEL SECURITY;
CREATE POLICY p11_owner ON "BelegabrufBerechtigung" FOR ALL TO PUBLIC
  USING ("userId" = ANY ((SELECT app_rls.visible_owners())::text[]) OR app_rls.is_shadow_of_user("userId") OR (SELECT app_rls.is_system()))
  WITH CHECK ("userId" = ANY ((SELECT app_rls.visible_owners())::text[]) OR app_rls.is_shadow_of_user("userId") OR (SELECT app_rls.is_system()));

ALTER TABLE "BelegabrufMeldung" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "BelegabrufMeldung" FORCE ROW LEVEL SECURITY;
CREATE POLICY p11_owner ON "BelegabrufMeldung" FOR ALL TO PUBLIC
  USING ("userId" = ANY ((SELECT app_rls.all_year_owners())::text[]) OR ("userId" || ':' || "steuerjahr") = ANY ((SELECT app_rls.agreed_partner_years())::text[]) OR app_rls.is_shadow_of_user("userId") OR (SELECT app_rls.is_system()))
  WITH CHECK ("userId" = ANY ((SELECT app_rls.all_year_owners())::text[]) OR ("userId" || ':' || "steuerjahr") = ANY ((SELECT app_rls.agreed_partner_years())::text[]) OR app_rls.is_shadow_of_user("userId") OR (SELECT app_rls.is_system()));
