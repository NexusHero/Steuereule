// ADR-0118 §7: the one-click unsubscribe token names the account, the kind and the channel, and only this server can mint one.
import { describe, expect, it } from 'vitest'
import { UnsubscribeTokens } from '../src/reminders/unsubscribe-token.js'

const tokens = new UnsubscribeTokens('a-long-better-auth-secret-for-the-test')

describe('UnsubscribeTokens', () => {
  it('reads back what it signed', () => {
    const token = tokens.sign({ userId: '0d6c1f2e-1111-4a2b-9c3d-123456789abc', kind: 'objection-deadline', channel: 'email' })
    expect(tokens.verify(token)).toEqual({ userId: '0d6c1f2e-1111-4a2b-9c3d-123456789abc', kind: 'objection-deadline', channel: 'email' })
  })

  it('is URL-safe and carries no address or tax content', () => {
    const token = tokens.sign({ userId: 'user-1', kind: 'filing-deadline', channel: 'email' })
    expect(token).toMatch(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/)
    expect(Buffer.from(token.split('.')[0]!, 'base64url').toString()).toBe('["user-1","filing-deadline","email"]')
  })

  it('refuses a token for another account, kind or key, and garbage', () => {
    const token = tokens.sign({ userId: 'user-1', kind: 'filing-deadline', channel: 'email' })
    const [, mac] = token.split('.')
    const other = Buffer.from('["user-2","filing-deadline","email"]').toString('base64url')
    expect(tokens.verify(`${other}.${mac}`)).toBeNull()
    expect(new UnsubscribeTokens('another-secret').verify(token)).toBeNull()
    expect(tokens.verify('')).toBeNull()
    expect(tokens.verify('abc')).toBeNull()
    expect(tokens.verify(`${Buffer.from('["user-1","newsletter","email"]').toString('base64url')}.${mac}`)).toBeNull()
  })

  it('refuses a payload that is not the three names, even when signed', () => {
    const signed = (payload: string) => tokens.signRaw(Buffer.from(payload).toString('base64url'))
    expect(tokens.verify(signed('{"userId":"user-1"}'))).toBeNull()
    expect(tokens.verify(signed('["user-1","newsletter","email"]'))).toBeNull()
    expect(tokens.verify(signed('["","filing-deadline","email"]'))).toBeNull()
  })
})
