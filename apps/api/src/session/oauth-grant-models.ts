import type { DBAdapter } from 'better-auth'

export const OAUTH_GRANT_MODELS = ['oauthRefreshToken', 'oauthAccessToken', 'oauthConsent'] as const

export async function disconnectAssistants(adapter: Pick<DBAdapter, 'deleteMany'>, userId: string): Promise<void> {
  for (const model of OAUTH_GRANT_MODELS) {
    await adapter.deleteMany({ model, where: [{ field: 'userId', value: userId }] })
  }
}
