-- Session tokens are stored as `sha256:<hex>` of the token, never the token itself (audit 2026-12-02,
-- hashed-session-token-adapter.ts). No schema change: the column is TEXT and unique already.
--
-- Live sessions keep working: the cookie still carries the raw token, and the application hashes it for the lookup,
-- which equals what is computed here. Nobody has to sign in again. Rows already in the stored form are left alone,
-- so the statement can run twice.
UPDATE "Session"
SET "token" = 'sha256:' || encode(sha256(convert_to("token", 'UTF8')), 'hex')
WHERE "token" NOT LIKE 'sha256:%';
