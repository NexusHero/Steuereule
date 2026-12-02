import { createHmac } from 'node:crypto'

/** RFC 6238 TOTP (HMAC-SHA1, base32 secret, 6 digits, 30s period) — the exact algorithm
 *  better-auth's own `createOTP(...).totp()` uses (verified against
 *  `@better-auth/utils/otp`: base32 alphabet "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567", SHA-1,
 *  counter = floor(now/period)). Independent of better-auth so a test cannot confirm a
 *  code against the same code it generated. */
export function generateTotp(secret: string, period = 30, digits = 6): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  let buffer = 0
  let bits = 0
  const bytes: number[] = []
  for (const c of secret.toUpperCase().replace(/=+$/, '')) {
    const v = alphabet.indexOf(c)
    if (v === -1) throw new Error(`invalid base32 char ${c}`)
    buffer = (buffer << 5) | v
    bits += 5
    if (bits >= 8) {
      bytes.push((buffer >>> (bits - 8)) & 0xff)
      bits -= 8
    }
  }
  const counter = Math.floor(Date.now() / 1000 / period)
  const counterBuf = Buffer.alloc(8)
  counterBuf.writeBigUInt64BE(BigInt(counter))
  const hmac = createHmac('sha1', Buffer.from(bytes)).update(counterBuf).digest()
  const offset = (hmac[hmac.length - 1] ?? 0) & 0x0f
  const code =
    (((hmac[offset] ?? 0) & 0x7f) << 24) |
    (((hmac[offset + 1] ?? 0) & 0xff) << 16) |
    (((hmac[offset + 2] ?? 0) & 0xff) << 8) |
    ((hmac[offset + 3] ?? 0) & 0xff)
  const truncated = code % 10 ** digits
  return truncated.toString().padStart(digits, '0')
}

/** Extracts the base32 TOTP secret out of an `otpauth://` URI. */
export function secretFromTotpUri(totpURI: string): string {
  const url = new URL(totpURI)
  const secret = url.searchParams.get('secret')
  if (!secret) throw new Error(`no secret in totpURI: ${totpURI}`)
  return secret
}
