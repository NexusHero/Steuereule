import { createHash, randomUUID } from 'node:crypto'
import { prisma } from './acceptance-server.js'

export async function createAssistantToken(
  userId: string,
  clientName = 'Claude Agent',
  scopes = ['openid', 'steuerdaten:read', 'steuerdaten:write', 'belege:write', 'zahllink:read'],
): Promise<{ rawToken: string; tokenHash: string; clientId: string }> {
  const rawToken = `test-bearer-${randomUUID()}`
  const tokenHash = createHash('sha256').update(rawToken).digest('base64url')
  const clientId = `client-${randomUUID()}`

  await prisma.oauthClient.create({
    data: {
      clientId,
      name: clientName,
      userId,
      scopes,
      redirectUris: ['http://localhost:8081/callback'],
    },
  })

  // The user consented to the assistant: every bearer request re-checks that the consent still exists (ADR-0052 §10).
  await prisma.oauthConsent.create({ data: { clientId, userId, scopes, resources: [], requestedUserInfoClaims: [] } })

  await prisma.oauthAccessToken.create({
    data: {
      token: tokenHash,
      clientId,
      userId,
      scopes,
      expiresAt: new Date(Date.now() + 3600_000),
    },
  })

  return { rawToken, tokenHash, clientId }
}
