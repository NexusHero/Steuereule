-- Operational concurrency metadata, outside the Prisma data model.
CREATE TABLE app_rls.case_revision (
  owner_id text PRIMARY KEY,
  revision uuid NOT NULL
);
ALTER TABLE app_rls.case_revision ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_rls.case_revision FORCE ROW LEVEL SECURITY;
CREATE POLICY revision_owner ON app_rls.case_revision
  USING (owner_id = app_rls.user_id() OR app_rls.is_system())
  WITH CHECK (owner_id = app_rls.user_id() OR app_rls.is_system());
GRANT SELECT, INSERT, UPDATE, DELETE ON app_rls.case_revision TO steuereule_app;

CREATE FUNCTION app_rls.erase_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM app_rls.case_revision WHERE owner_id = to_jsonb(OLD)->>TG_ARGV[0];
  RETURN OLD;
END $$;
CREATE TRIGGER erase_account_revision AFTER DELETE ON "User"
  FOR EACH ROW EXECUTE FUNCTION app_rls.erase_revision('id');
CREATE TRIGGER erase_guest_revision AFTER DELETE ON "GuestActivity"
  FOR EACH ROW EXECUTE FUNCTION app_rls.erase_revision('userId');
