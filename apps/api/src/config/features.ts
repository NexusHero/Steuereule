/**
 * § 35a household services and § 33 medical expenses (Ticket #443 Slice 5, ADR-0032), on since ADR-0077.
 * Estimate, interview, MCP and printout no longer read this constant: they treat both as always on. Only the
 * advisor still passes it on (advisor/advisor-case-digest.ts); setting it to false would change the advisor alone.
 */
export const HOUSEHOLD_AND_HEALTH_BOOSTERS = true
