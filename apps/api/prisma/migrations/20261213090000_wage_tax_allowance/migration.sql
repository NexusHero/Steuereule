-- A Freibetrag of § 39a EStG the user applied for (#650): the year it starts, the last year it holds, whether it makes
-- the return mandatory (§ 46 Abs. 2 Nr. 4 EStG) and the day of the application. One row per person and first year.
CREATE TABLE "LohnsteuerFreibetrag" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "steuerjahr" INTEGER NOT NULL,
    "gueltigBis" INTEGER NOT NULL,
    "erklaerungspflicht" TEXT NOT NULL,
    "beantragtAm" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LohnsteuerFreibetrag_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "LohnsteuerFreibetrag_userId_steuerjahr_key" ON "LohnsteuerFreibetrag"("userId", "steuerjahr");
CREATE INDEX "LohnsteuerFreibetrag_userId_steuerjahr_idx" ON "LohnsteuerFreibetrag"("userId", "steuerjahr");

-- The same owner policy as every per-year table of the person (P11, partner consent per year).
ALTER TABLE "LohnsteuerFreibetrag" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "LohnsteuerFreibetrag" FORCE ROW LEVEL SECURITY;
CREATE POLICY p11_owner ON "LohnsteuerFreibetrag" FOR ALL TO PUBLIC
  USING ("userId" = ANY ((SELECT app_rls.all_year_owners())::text[]) OR ("userId" || ':' || "steuerjahr") = ANY ((SELECT app_rls.agreed_partner_years())::text[]) OR app_rls.is_shadow_of_user("userId") OR (SELECT app_rls.is_system()))
  WITH CHECK ("userId" = ANY ((SELECT app_rls.all_year_owners())::text[]) OR ("userId" || ':' || "steuerjahr") = ANY ((SELECT app_rls.agreed_partner_years())::text[]) OR app_rls.is_shadow_of_user("userId") OR (SELECT app_rls.is_system()));
