// The device flow stamps the session it mints (not fresh, absolute cap from the approval). The session table holds
// only the hash of a token (audit 2026-12-02), so the stamp must find the row by the hash, and a miss must fail the
// exchange instead of leaving an unstamped session behind.
import { describe, expect, it, vi } from 'vitest'
import { hashSessionToken } from '../src/session/hashed-session-token-adapter.js'
import { PrismaDeviceCodeRepository } from '../src/device/device-code.repository.prisma.js'

function repositoryWith(row: { id: string; expiresAt: Date } | null) {
  const findUnique = vi.fn(async () => row)
  const update = vi.fn(async () => ({}))
  const repository = new PrismaDeviceCodeRepository({ session: { findUnique, update } } as never)
  return { repository, findUnique, update }
}

describe('PrismaDeviceCodeRepository.anchorSession', () => {
  const createdAt = new Date('2026-12-01T10:00:00Z')
  const latestExpiry = new Date('2026-12-30T10:00:00Z')

  it('looks the session up by the hash of its token and stamps it', async () => {
    const { repository, findUnique, update } = repositoryWith({ id: 's1', expiresAt: new Date('2027-02-01T00:00:00Z') })
    await repository.anchorSession('raw-token', createdAt, latestExpiry)
    expect(findUnique).toHaveBeenCalledWith({ where: { token: hashSessionToken('raw-token') }, select: { id: true, expiresAt: true } })
    expect(update).toHaveBeenCalledWith({ where: { id: 's1' }, data: { createdAt, expiresAt: latestExpiry } })
  })

  it('fails loudly when the session is not there, rather than leaving it unstamped', async () => {
    const { repository, update } = repositoryWith(null)
    await expect(repository.anchorSession('raw-token', createdAt, latestExpiry)).rejects.toThrow(/not found/)
    expect(update).not.toHaveBeenCalled()
  })
})
