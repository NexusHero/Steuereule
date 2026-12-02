// ADR-0117 at the navigator: every root route that reads or changes an account's data stands behind the
// second-factor gate. A password account without its factor sees the set-up there, whichever address it opened.
// The routes are stand-ins: this tests the wiring in RootNavigator, not the screens (SecondFactorGate.test.tsx
// covers the gate itself).
import { describe, it, expect, vi } from 'vitest'
import { screen } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { server } from '../../test/test-msw-server'
import { renderWithQuery } from '../../test/test-render'
import { createAppAuthClient } from '../auth/auth-client'
import { AuthClientProvider } from '../auth/AuthClientProvider'
import { SubmissionGateProvider } from './SubmissionGateContext'
import { RootNavigator } from './RootNavigator'

vi.mock('./routes/AppRoute', async () => ({ AppRoute: (await import('./stubScreen')).stubScreen('app') }))
vi.mock('./routes/PrintoutRoute', async () => ({ PrintoutRoute: (await import('./stubScreen')).stubScreen('printout') }))
vi.mock('./routes/ConfirmationRoute', async () => ({ ConfirmationRoute: (await import('./stubScreen')).stubScreen('confirmation') }))
vi.mock('./routes/entryRoutes', async (importOriginal) => {
  const { stubScreen } = await import('./stubScreen')
  return {
    ...(await importOriginal<typeof import('./routes/entryRoutes')>()),
    DeviceRoute: stubScreen('device'),
    OauthConsentRoute: stubScreen('oauth-consent'),
  }
})

const GATED_ROUTES = [
  { route: 'App', path: '/app', stub: 'stub-app' },
  { route: 'Printout', path: '/app/steuerjahr/2025/ausdruck', stub: 'stub-printout' },
  { route: 'Confirmation', path: '/app/steuerjahr/2025/bestaetigung', stub: 'stub-confirmation' },
  { route: 'Device', path: '/device?user_code=K7QX-9F2M', stub: 'stub-device' },
  { route: 'OauthConsent', path: '/oauth/consent?client_id=assistant', stub: 'stub-oauth-consent' },
] as const

/** A signed-in password account, with or without its second factor; the server's status says the same. */
function signedInAccount(twoFactorEnabled: boolean) {
  const now = new Date().toISOString()
  server.use(
    http.get('*/api/auth/get-session', () =>
      HttpResponse.json({
        user: { id: 'user-1', email: 'anna@example.com', emailVerified: true, name: 'Anna', twoFactorEnabled, createdAt: now, updatedAt: now },
        session: { id: 'session-1', userId: 'user-1', token: 'tok', createdAt: now, updatedAt: now, expiresAt: now },
      }),
    ),
    http.get('*/v1/account/second-factor', () => HttpResponse.json({ required: true, enabled: twoFactorEnabled })),
  )
}

function renderAt(path: string) {
  window.history.pushState({}, '', path)
  return renderWithQuery(
    <AuthClientProvider client={createAppAuthClient('http://localhost:3000')}>
      <SubmissionGateProvider>
        <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
          <RootNavigator />
        </SafeAreaProvider>
      </SubmissionGateProvider>
    </AuthClientProvider>,
  )
}

describe('RootNavigator: the second-factor gate in front of the account routes (ADR-0117)', () => {
  it.each(GATED_ROUTES)('$route ($path): a password account without its second factor gets the set-up, not the screen', async ({ path, stub }) => {
    signedInAccount(false)
    renderAt(path)

    expect(await screen.findByTestId('zweifaktor-pflicht')).toBeTruthy()
    expect(screen.queryByTestId(stub)).toBeNull()
  })

  // The control for the absence above: the same address shows the route's own screen once the factor is on.
  it.each(GATED_ROUTES)('$route ($path): an account with its second factor gets the screen', async ({ path, stub }) => {
    signedInAccount(true)
    renderAt(path)

    expect(await screen.findByTestId(stub)).toBeTruthy()
    expect(screen.queryByTestId('zweifaktor-pflicht')).toBeNull()
  })
})
