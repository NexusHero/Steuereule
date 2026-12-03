-- The effect of an owl draft the user confirmed (ADR-0120): year, field, the change of the refund by the app's own
-- estimate at the moment of the confirmation (its lower and its upper end), and the day. The field and both ends
-- of the effect are field-encrypted text.
CREATE TABLE "EulenWirkung" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "steuerjahr" INTEGER NOT NULL,
    "aktionId" TEXT NOT NULL,
    "feldschluessel" TEXT NOT NULL,
    "wirkungVonEur" TEXT NOT NULL,
    "wirkungBisEur" TEXT NOT NULL,
    "bestaetigtAm" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EulenWirkung_pkey" PRIMARY KEY ("id")
);

-- A draft is recorded once: a re-apply of an undone draft finds its row removed, a double apply is refused here.
CREATE UNIQUE INDEX "EulenWirkung_userId_aktionId_key" ON "EulenWirkung"("userId", "aktionId");
CREATE INDEX "EulenWirkung_userId_steuerjahr_idx" ON "EulenWirkung"("userId", "steuerjahr");

-- The same owner policy as every per-year table of the person (P11, partner consent per year).
ALTER TABLE "EulenWirkung" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "EulenWirkung" FORCE ROW LEVEL SECURITY;
CREATE POLICY p11_owner ON "EulenWirkung" FOR ALL TO PUBLIC
  USING ("userId" = ANY ((SELECT app_rls.all_year_owners())::text[]) OR ("userId" || ':' || "steuerjahr") = ANY ((SELECT app_rls.agreed_partner_years())::text[]) OR app_rls.is_shadow_of_user("userId") OR (SELECT app_rls.is_system()))
  WITH CHECK ("userId" = ANY ((SELECT app_rls.all_year_owners())::text[]) OR ("userId" || ':' || "steuerjahr") = ANY ((SELECT app_rls.agreed_partner_years())::text[]) OR app_rls.is_shadow_of_user("userId") OR (SELECT app_rls.is_system()));
