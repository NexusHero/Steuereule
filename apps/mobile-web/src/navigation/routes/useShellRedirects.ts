import { useEffect, useRef } from 'react'
import { useLinkTo } from '@react-navigation/native'
import { useAccountSession } from '../../auth/useAccountSession'
import { rememberPendingPath, rememberReturnTo, rememberedPendingPath, rememberedReturnTo } from '../../routing/sessionMemory'
import { viewAfterInterview } from '../../screens/funnel/afterTheInterview'
import { useShellState } from '../../routing/ShellState'

/**
 * Where the tabbed shell sends someone on its own: away to the sign-in when the session ends elsewhere, on from
 * the funnel once the interview is through, and back to a remembered place after signing in.
 */
export function useShellRedirects(): void {
  const { state: sessionState } = useAccountSession()
  const linkTo = useLinkTo()
  const { taxYear, pendingPath, setPendingPath, setFunnelPath, openCockpitScreen, onSignedOut } = useShellState()

  // Signed out elsewhere (another device revoked this session, or it expired) while the app is open:
  // leave for the sign-in instead of carrying on as a guest (#450 Teil 5A).
  const previousStatus = useRef(sessionState.status)
  useEffect(() => {
    const before = previousStatus.current
    previousStatus.current = sessionState.status
    if (before === 'signed-in' && sessionState.status === 'signed-out') onSignedOut()
  }, [sessionState.status, onSignedOut])

  useEffect(() => {
    if (pendingPath === null) return
    const view = viewAfterInterview(pendingPath, sessionState.status)
    if (view === null) return
    setPendingPath(null)
    // A guest goes to the Konto-Wand and leaves for registration — remember where they were heading.
    rememberPendingPath(view === 'konto-wand' ? pendingPath : null)
    switch (view) {
      case 'konto-wand':
        openCockpitScreen('AccountWall', undefined)
        break
      case 'rente':
        openCockpitScreen('Pension', { year: taxYear })
        break
      case 'ch':
        openCockpitScreen('CrossBorder', { year: taxYear })
        break
      case 'lstb':
        openCockpitScreen('Lstb', { year: taxYear })
        break
    }
  }, [pendingPath, sessionState.status, setPendingPath, openCockpitScreen, taxYear])

  // Back from registration / login / onboarding with an account: prefer a deep-link return URL over the pending path.
  useEffect(() => {
    if (sessionState.status !== 'signed-in') return
    const returnTo = rememberedReturnTo()
    if (returnTo !== null) {
      rememberReturnTo(null)
      rememberPendingPath(null)
      linkTo(returnTo)
      return
    }
    const remembered = rememberedPendingPath()
    if (remembered === null) return
    rememberPendingPath(null)
    setFunnelPath(remembered)
    setPendingPath(remembered)
  }, [sessionState.status, linkTo, setFunnelPath, setPendingPath])
}
