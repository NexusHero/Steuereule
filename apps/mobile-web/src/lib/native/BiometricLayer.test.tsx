// The biometric lock of the native app (ADR-0122 rule 5): the one-time offer after the first sign-in, and the lock
// drawn over every layer that can be on top while the app is locked. The system prompt is the BiometricAuth seam,
// answered here by the test.
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { Pressable, Text } from 'react-native'
import { renderInApp } from '../../../test/test-render'
import { useConfirmAction } from '../../confirm/useConfirmAction'
import { BiometricLockProvider, BiometricOffer } from './BiometricLayer'
import type { BiometricAuth } from './biometricAuth'
import { forgetBiometricChoice, readBiometricLock, readBiometricOffered, writeBiometricLock } from './biometricPreference'
import { NativeGates, PresentedLayerCurtains } from './NativeGates'

const session = vi.hoisted(() => ({ status: 'signed-in' as 'signed-in' | 'signed-out' }))
vi.mock('../../auth/useAccountSession', () => ({ useAccountSession: () => ({ state: { status: session.status } }) }))
vi.mock('./useConnectivity', () => ({ useConnectivity: () => true }))

function authOf(overrides: Partial<BiometricAuth> = {}): BiometricAuth {
  return { isAvailable: vi.fn(async () => true), authenticate: vi.fn(async () => true), ...overrides } as BiometricAuth
}

/** The app as App.tsx composes it, with a presented sheet above the root, as a native-stack modal route draws it. */
function LockedApp({ auth, sheet = null }: { readonly auth: BiometricAuth; readonly sheet?: ReactNode }) {
  return (
    <BiometricLockProvider auth={auth} native>
      <NativeGates native>
        <Text>app</Text>
        <BiometricOffer auth={auth} native />
      </NativeGates>
      {sheet}
    </BiometricLockProvider>
  )
}

beforeEach(() => {
  forgetBiometricChoice()
  session.status = 'signed-in'
})
afterEach(cleanup)

describe('the biometric offer', () => {
  it('renders nothing outside the native app', () => {
    const { container } = renderInApp(
      <BiometricLockProvider auth={authOf()} native={false}>
        <BiometricOffer auth={authOf()} native={false} />
        <PresentedLayerCurtains />
      </BiometricLockProvider>,
    )
    expect(container.innerHTML).toBe('')
  })

  it('offers the lock once after sign-in, and switching it on needs the device to prove it can unlock', async () => {
    const auth = authOf({ authenticate: vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true) })
    renderInApp(<BiometricOffer auth={auth} native />)
    await screen.findByTestId('biometrie-angebot')

    fireEvent.click(screen.getByTestId('biometrie-angebot-annehmen'))
    await waitFor(() => expect(auth.authenticate).toHaveBeenCalledTimes(1))
    expect(screen.getByTestId('biometrie-angebot')).toBeTruthy()
    expect(readBiometricLock()).toBe(false)

    fireEvent.click(screen.getByTestId('biometrie-angebot-annehmen'))
    await waitFor(() => expect(screen.queryByTestId('biometrie-angebot')).toBeNull())
    expect(readBiometricLock()).toBe(true)
    expect(readBiometricOffered()).toBe(true)
  })

  it('remembers a declined offer without turning the lock on', async () => {
    renderInApp(<BiometricOffer auth={authOf()} native />)
    fireEvent.click(await screen.findByTestId('biometrie-angebot-ablehnen'))
    await waitFor(() => expect(screen.queryByTestId('biometrie-angebot')).toBeNull())
    expect(readBiometricOffered()).toBe(true)
    expect(readBiometricLock()).toBe(false)
  })

  it('makes no offer when the device cannot do biometrics, when it was offered before, or when nobody is signed in', async () => {
    const unavailable = authOf({ isAvailable: vi.fn(async () => false) })
    renderInApp(<BiometricOffer auth={unavailable} native />)
    await waitFor(() => expect(unavailable.isAvailable).toHaveBeenCalled())
    expect(screen.queryByTestId('biometrie-angebot')).toBeNull()
    cleanup()

    const offeredBefore = authOf()
    renderInApp(<BiometricOffer auth={offeredBefore} native />)
    fireEvent.click(await screen.findByTestId('biometrie-angebot-ablehnen'))
    cleanup()
    const again = authOf()
    renderInApp(<BiometricOffer auth={again} native />)
    await act(async () => {})
    expect(again.isAvailable).not.toHaveBeenCalled()
    cleanup()

    forgetBiometricChoice()
    session.status = 'signed-out'
    const signedOut = authOf()
    renderInApp(<BiometricOffer auth={signedOut} native />)
    await act(async () => {})
    expect(signedOut.isAvailable).not.toHaveBeenCalled()
  })
})

describe('the biometric lock', () => {
  it('starts locked at a cold start with the lock on, asks by itself, and opens once the biometrics pass', async () => {
    writeBiometricLock(true)
    const auth = authOf()
    renderInApp(<LockedApp auth={auth} />)
    await waitFor(() => expect(auth.authenticate).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(screen.queryByTestId('biometrie-sperre')).toBeNull())
  })

  it('stays locked and says so when the biometrics fail, and tries again on a tap', async () => {
    writeBiometricLock(true)
    const auth = authOf({ authenticate: vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true) })
    renderInApp(<LockedApp auth={auth} />)
    await screen.findByTestId('biometrie-sperre-fehler')
    expect(screen.getByTestId('biometrie-sperre')).toBeTruthy()

    fireEvent.click(screen.getByTestId('biometrie-entsperren'))
    await waitFor(() => expect(screen.queryByTestId('biometrie-sperre')).toBeNull())
    expect(auth.authenticate).toHaveBeenCalledTimes(2)
  })

  it('is drawn over a presented sheet as well as over the root, with one system prompt for both', async () => {
    writeBiometricLock(true)
    const auth = authOf({ authenticate: vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true) })
    renderInApp(
      <LockedApp
        auth={auth}
        sheet={
          <>
            <Text>Kapital</Text>
            <PresentedLayerCurtains />
          </>
        }
      />,
    )
    await waitFor(() => expect(screen.getAllByTestId('biometrie-sperre-fehler')).toHaveLength(2))
    expect(screen.getAllByTestId('biometrie-sperre')).toHaveLength(2)
    expect(auth.authenticate).toHaveBeenCalledTimes(1)

    // The sheet's curtain is the one on top: unlocking from it opens every layer.
    fireEvent.click(screen.getAllByTestId('biometrie-entsperren')[1]!)
    await waitFor(() => expect(screen.queryAllByTestId('biometrie-sperre')).toHaveLength(0))
    expect(auth.authenticate).toHaveBeenCalledTimes(2)
  })

  it('sets an open confirmation aside while locked, so nothing is confirmed behind the lock, and asks again after', async () => {
    const run = vi.fn()
    function Deleting() {
      const confirm = useConfirmAction('householdDelete')
      return (
        <>
          <Pressable testID="loeschen" onPress={() => confirm.ask(run)} />
          {confirm.dialog}
        </>
      )
    }
    let unlock: (passed: boolean) => void = () => undefined
    const auth = authOf({ authenticate: vi.fn(() => new Promise<boolean>((resolve) => (unlock = resolve))) })
    writeBiometricLock(true)
    renderInApp(<LockedApp auth={auth} sheet={<Deleting />} />)
    await waitFor(() => expect(auth.authenticate).toHaveBeenCalled())
    fireEvent.click(screen.getByTestId('loeschen'))
    expect(screen.queryByTestId('rueckfrage-householdDelete')).toBeNull()
    await act(async () => unlock(true))
    expect(await screen.findByTestId('rueckfrage-householdDelete')).toBeTruthy()
    expect(run).not.toHaveBeenCalled()
  })
})
