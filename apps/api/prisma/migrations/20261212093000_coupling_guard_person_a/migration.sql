-- Who is Person A of a coupling row (security audit of 2026-12-02).
--
-- `app_rls.all_year_owners()` gives Person B the rows of every year of each Person A she is coupled with, and it
-- reads that from the coupling rows. The owner policies of both link tables accept a row when either side is the
-- caller, and `app_rls.guard_person_b` lets a caller name herself as Person B. Together they accepted
-- `INSERT … (Person A = <any account>, Person B = <caller>)`, and an UPDATE that moves an own row to another
-- Person A: the caller would have reached every row of that account. No path of the application writes such a
-- row for a caller; the database now refuses it itself.
--
-- A request writes a coupling row only for a Person A who is the caller: on INSERT, and on UPDATE when Person A
-- changes. Every write that names another account as Person A is a named system path already
-- (`app_rls.is_system()`): redeeming an invitation ('partner-invitation' updates Person A's row and links her
-- household), the household link of a consented year ('household-link'), the guest takeover ('guest-takeover'
-- moves the guest's row to the account) and the migrations. An UPDATE that keeps Person A (B's consent, the end
-- year of the link, A's own changes) is not touched by this guard; `guard_person_b` keeps deciding who becomes
-- Person B and who changes B's consent.
--
-- Triggers and one function only: no table or column changes.

-- TG_ARGV[0]: the Person A column.
CREATE OR REPLACE FUNCTION app_rls.guard_person_a() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog
  AS $fn$
  DECLARE
    new_a text := to_jsonb(NEW) ->> TG_ARGV[0];
  BEGIN
    IF TG_OP = 'UPDATE' THEN
      IF new_a IS NOT DISTINCT FROM (to_jsonb(OLD) ->> TG_ARGV[0]) THEN RETURN NEW; END IF;
    END IF;
    -- Without an identity `app_rls.user_id()` is NULL and the comparison is not true: refused.
    IF (SELECT app_rls.is_system()) OR new_a = app_rls.user_id() THEN RETURN NEW; END IF;
    RAISE EXCEPTION 'only Person A or a named system path writes a coupling row for that Person A on "%"', TG_TABLE_NAME
      USING ERRCODE = 'insufficient_privilege';
  END
  $fn$;

CREATE TRIGGER "SteuerjahrKopplung_person_a_guard" BEFORE INSERT OR UPDATE ON "SteuerjahrKopplung"
  FOR EACH ROW EXECUTE FUNCTION app_rls.guard_person_a('personAUserId');
CREATE TRIGGER "PartnerVerknuepfung_person_a_guard" BEFORE INSERT OR UPDATE ON "PartnerVerknuepfung"
  FOR EACH ROW EXECUTE FUNCTION app_rls.guard_person_a('personANutzerId');
