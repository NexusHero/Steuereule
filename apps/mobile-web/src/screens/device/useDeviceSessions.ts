import { deviceSessionsControllerSessions, isApiError, isNetworkError } from '@steuereule/api-client'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useAuthClient } from '../../auth/AuthClientProvider'
import { useAccountSession } from '../../auth/useAccountSession'
import { RequestFailedError, classifyByStatus, classifyThrown } from '../../net/failure-reason'

/**
 * A row of the device list. Named by the session's id, never its token: the server hands no token to JavaScript
 * (WEB-22) and `/revoke-session` accepts the id of one of the caller's own sessions.
 */
export interface DeviceSessionRow {
  readonly id: string
  readonly userAgent: string | null
  readonly updatedAt: string
  readonly region?: string | null
  readonly isCurrent: boolean
}

const DEVICE_SESSIONS_QUERY_KEY = ['device-sessions'] as const

export function useDeviceSessions() {
  const authClient = useAuthClient()
  const queryClient = useQueryClient()
  const { state: sessionState } = useAccountSession()
  const currentId = sessionState.status === 'signed-in' ? sessionState.session.session.id : undefined

  const sessionsQuery = useQuery({
    queryKey: [...DEVICE_SESSIONS_QUERY_KEY, currentId],
    queryFn: async (): Promise<Omit<DeviceSessionRow, 'isCurrent'>[]> => {
      const { data } = await deviceSessionsControllerSessions().catch((thrown: unknown) => {
        throw new RequestFailedError('Session list unavailable', isApiError(thrown) ? classifyByStatus(thrown.status) : isNetworkError(thrown) ? 'unreachable' : classifyThrown(thrown))
      })
      if (!Array.isArray(data)) {
        throw new RequestFailedError('Device session query returned an unusable body', 'unknown')
      }
      return data.map((session) => ({
        id: session.id,
        region: session.region ?? null,
        userAgent: session.userAgent ?? null,
        updatedAt: typeof session.updatedAt === 'string' ? session.updatedAt : new Date(session.updatedAt).toISOString(),
      }))
    },
  })

  const revokeMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await authClient.revokeSession({ token: id })
      if (error) throw new Error('revokeSession failed')
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: DEVICE_SESSIONS_QUERY_KEY })
    },
  })

  const sessions = sessionsQuery.data?.map((session) => ({
    ...session,
    isCurrent: currentId === session.id,
  }))

  return { sessionsQuery: { ...sessionsQuery, data: sessions }, revokeMutation }
}
