-- ADR-0126 §6: the active minutes per tax year and the switch that turns the counting off.

-- CreateTable
CREATE TABLE "AktiveZeit" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "steuerjahr" INTEGER NOT NULL,
    "minuten" INTEGER NOT NULL DEFAULT 0,
    "gezaehltBis" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AktiveZeit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AktiveZeitEinstellung" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "messen" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AktiveZeitEinstellung_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AktiveZeit_userId_steuerjahr_key" ON "AktiveZeit"("userId", "steuerjahr");

-- CreateIndex
CREATE UNIQUE INDEX "AktiveZeitEinstellung_userId_key" ON "AktiveZeitEinstellung"("userId");

-- P11 row-level security, the shape of the owl's setting: only the owner (or a system reason) sees the rows.
ALTER TABLE "AktiveZeit" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AktiveZeit" FORCE ROW LEVEL SECURITY;
-- A table with a tax year: the agreed year of a Person B, as 20261206090000_review_partner_consent_per_year asks.
CREATE POLICY p11_owner ON "AktiveZeit" FOR ALL TO PUBLIC
  USING ("userId" = ANY ((SELECT app_rls.all_year_owners())::text[]) OR ("userId" || ':' || "steuerjahr") = ANY ((SELECT app_rls.agreed_partner_years())::text[]) OR app_rls.is_shadow_of_user("userId") OR (SELECT app_rls.is_system()))
  WITH CHECK ("userId" = ANY ((SELECT app_rls.all_year_owners())::text[]) OR ("userId" || ':' || "steuerjahr") = ANY ((SELECT app_rls.agreed_partner_years())::text[]) OR app_rls.is_shadow_of_user("userId") OR (SELECT app_rls.is_system()));

ALTER TABLE "AktiveZeitEinstellung" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AktiveZeitEinstellung" FORCE ROW LEVEL SECURITY;
CREATE POLICY p11_owner ON "AktiveZeitEinstellung" FOR ALL TO PUBLIC
  USING ("userId" = ANY ((SELECT app_rls.visible_owners())::text[]) OR app_rls.is_shadow_of_user("userId") OR (SELECT app_rls.is_system()))
  WITH CHECK ("userId" = ANY ((SELECT app_rls.visible_owners())::text[]) OR app_rls.is_shadow_of_user("userId") OR (SELECT app_rls.is_system()));
