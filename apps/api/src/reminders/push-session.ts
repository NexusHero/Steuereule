import { SESSION_ABSOLUTE_MAX_AGE_MS } from '../session/session-lifetime.js'

/**
 * A push registration is served only while the session that registered it is alive (ADR-0122 rule 11): not expired
 * and within the absolute cap (ADR-0103), the same rule `UserContextGuard` applies to the session itself. A row whose
 * session is gone is removed by the database cascade; one whose session merely ran out is removed by the reminder run.
 */
export function liveSessionWhere(now: Date) {
  return { expiresAt: { gt: now }, createdAt: { gt: new Date(now.getTime() - SESSION_ABSOLUTE_MAX_AGE_MS) } }
}

/** The rows the reminder run removes: no session (a row of the previous release) or a session that ran out. */
export function endedSessionWhere(now: Date) {
  return { OR: [{ sessionId: null }, { session: { is: { OR: [{ expiresAt: { lte: now } }, { createdAt: { lte: new Date(now.getTime() - SESSION_ABSOLUTE_MAX_AGE_MS) } }] } } }] }
}
