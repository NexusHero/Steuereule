-- ADR-0118: deadline reminders. The consent per account, kind and channel, and the log of claimed reminders whose
-- unique index lets one run claim each reminder. Expand-only, two new tables.
-- CreateTable
CREATE TABLE "ErinnerungEinwilligung" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "art" TEXT NOT NULL,
    "kanal" TEXT NOT NULL,
    "erteiltAm" TIMESTAMP(3) NOT NULL,
    "widerrufenAm" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ErinnerungEinwilligung_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ErinnerungVersand" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "art" TEXT NOT NULL,
    "steuerjahr" INTEGER NOT NULL,
    "fristEnde" TEXT NOT NULL,
    "tageVorher" INTEGER NOT NULL,
    "kanal" TEXT NOT NULL,
    "verschicktAm" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ErinnerungVersand_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ErinnerungEinwilligung_userId_art_kanal_key" ON "ErinnerungEinwilligung"("userId", "art", "kanal");

-- CreateIndex
CREATE INDEX "ErinnerungVersand_fristEnde_idx" ON "ErinnerungVersand"("fristEnde");

-- CreateIndex
CREATE UNIQUE INDEX "ErinnerungVersand_userId_art_steuerjahr_fristEnde_tageVorhe_key" ON "ErinnerungVersand"("userId", "art", "steuerjahr", "fristEnde", "tageVorher", "kanal");


-- P11 row-level security, the shapes of the neighbouring tables: the consent like the owl's consent, the log of a
-- tax year like TaxYear (Person A reaches Person B only for an agreed year).
ALTER TABLE "ErinnerungEinwilligung" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ErinnerungEinwilligung" FORCE ROW LEVEL SECURITY;
CREATE POLICY p11_owner ON "ErinnerungEinwilligung" FOR ALL TO PUBLIC
  USING ("userId" = ANY ((SELECT app_rls.visible_owners())::text[]) OR app_rls.is_shadow_of_user("userId") OR (SELECT app_rls.is_system()))
  WITH CHECK ("userId" = ANY ((SELECT app_rls.visible_owners())::text[]) OR app_rls.is_shadow_of_user("userId") OR (SELECT app_rls.is_system()));

ALTER TABLE "ErinnerungVersand" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ErinnerungVersand" FORCE ROW LEVEL SECURITY;
CREATE POLICY p11_owner ON "ErinnerungVersand" FOR ALL TO PUBLIC
  USING ("userId" = ANY ((SELECT app_rls.all_year_owners())::text[]) OR ("userId" || ':' || "steuerjahr") = ANY ((SELECT app_rls.agreed_partner_years())::text[]) OR app_rls.is_shadow_of_user("userId") OR (SELECT app_rls.is_system()))
  WITH CHECK ("userId" = ANY ((SELECT app_rls.all_year_owners())::text[]) OR ("userId" || ':' || "steuerjahr") = ANY ((SELECT app_rls.agreed_partner_years())::text[]) OR app_rls.is_shadow_of_user("userId") OR (SELECT app_rls.is_system()));
