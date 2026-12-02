-- The notice on income tax prepayments of a year (§ 37 Abs. 3 EStG, ADR-0119). Expand only: a new table, nothing
-- existing changes. The four amounts are field-encrypted by the application (ADR-0008).
CREATE TABLE "Vorauszahlungsbescheid" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "steuerjahr" INTEGER NOT NULL,
    "bescheiddatum" TEXT,
    "betragMaerz" TEXT,
    "betragJuni" TEXT,
    "betragSeptember" TEXT,
    "betragDezember" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Vorauszahlungsbescheid_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Vorauszahlungsbescheid_userId_steuerjahr_key" ON "Vorauszahlungsbescheid"("userId", "steuerjahr");

CREATE INDEX "Vorauszahlungsbescheid_userId_idx" ON "Vorauszahlungsbescheid"("userId");

-- Row-level security like the other tax tables (P11, the per-year partner form of 20261206090000).
ALTER TABLE "Vorauszahlungsbescheid" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Vorauszahlungsbescheid" FORCE ROW LEVEL SECURITY;
CREATE POLICY p11_owner ON "Vorauszahlungsbescheid" FOR ALL TO PUBLIC
  USING ("userId" = ANY ((SELECT app_rls.all_year_owners())::text[]) OR ("userId" || ':' || "steuerjahr") = ANY ((SELECT app_rls.agreed_partner_years())::text[]) OR app_rls.is_shadow_of_user("userId") OR (SELECT app_rls.is_system()))
  WITH CHECK ("userId" = ANY ((SELECT app_rls.all_year_owners())::text[]) OR ("userId" || ':' || "steuerjahr") = ANY ((SELECT app_rls.agreed_partner_years())::text[]) OR app_rls.is_shadow_of_user("userId") OR (SELECT app_rls.is_system()));
