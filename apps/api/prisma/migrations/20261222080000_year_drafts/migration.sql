CREATE TABLE "YearDraft" (
  "id" TEXT PRIMARY KEY,
  "userId" TEXT NOT NULL,
  "taxYear" INTEGER NOT NULL,
  "area" TEXT NOT NULL,
  "revision" INTEGER NOT NULL,
  "payload" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX "YearDraft_userId_taxYear_area_key" ON "YearDraft"("userId", "taxYear", "area");
ALTER TABLE "YearDraft" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "YearDraft" FORCE ROW LEVEL SECURITY;
CREATE POLICY p11_owner ON "YearDraft"
  USING ("userId" = app_rls.user_id() OR app_rls.is_shadow_of_user("userId") OR app_rls.is_system())
  WITH CHECK ("userId" = app_rls.user_id() OR app_rls.is_shadow_of_user("userId") OR app_rls.is_system());
GRANT SELECT, INSERT, UPDATE, DELETE ON "YearDraft" TO steuereule_app;
