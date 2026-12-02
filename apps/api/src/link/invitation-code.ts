import { createHash, randomBytes } from 'node:crypto'

/**
 * A partner invitation code lets whoever holds it join a tax year and reach Person A's data, so the database
 * keeps only its SHA-256 (audit 2026-12-02): a copy of the table opens no invitation. The code is 64 random bits
 * and lives 14 days, which a hash of it does not give away within that time. The plain code is returned once,
 * by the call that minted it.
 */
export function newInvitationCode(): string {
  return randomBytes(8).toString('hex').toUpperCase()
}

/** The stored form of a code; the person typing it may add spaces or use lower case. */
export function hashInvitationCode(code: string): string {
  return createHash('sha256').update(code.trim().toUpperCase()).digest('hex')
}
