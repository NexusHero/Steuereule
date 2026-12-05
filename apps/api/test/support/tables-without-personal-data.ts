/**
 * Tables without a row-level-security policy, each with the reason (P11, finding H2-10). Nothing here may hold data
 * about a person. One list for both checks: the lock test reads the migrations against it, the integration test the
 * migrated database, so a table added here is expected to be without RLS in both.
 */
export const TABLES_WITHOUT_PERSONAL_DATA: Readonly<Record<string, string>> = {
  OauthResource: 'the MCP resource server entries, seeded configuration (registry: no personal data)',
  OauthClientResource: 'which client may ask for which resource; configuration (registry: no personal data)',
  OauthClientAssertion: 'replay guard of client assertions: a JWT id and its expiry (registry: no personal data)',
  Jwks: "better-auth's signing keys, encrypted (registry: no personal data)",
  ReceiptObjectSweep: 'the start position of the receipt bucket sweep, a few characters of a key (registry: no personal data)',
}
