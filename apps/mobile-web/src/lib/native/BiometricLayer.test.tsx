// The biometric lock layer of the native app (ADR-0122 rule 5): the one-time offer after the first sign-in and the
// lock screen over a locked app. The system prompt is the BiometricAuth seam, answered here by the test.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { renderInApp } from '../../../test/test-render'
import { BiometricLayer } from './BiometricLayer'
import type { BiometricAuth } from './biometricAuth'
import { forgetBiometricChoice, readBiometricLock, readBiometricOffered, writeBiometricLock } from './biometricPreference'

const session = vi.hoisted(() => ({ status: 'signed-in' as 'signed-in' | 'signed-out' }))
vi.mock('../../auth/useAccountSession', () => ({ useAccountSession: () => ({ state: { status: session.status } }) }))

function authOf(overrides: Partial<BiometricAuth> = {}): BiometricAuth {
  return { isAvailable: vi.fn(async () => true), authenticate: vi.fn(async () => true), ...overrides } as BiometricAuth
}

beforeEach(() => {
  forgetBiometricChoice()
  session.status = 'signed-in'
})
afterEach(cleanup)

describe('BiometricLayer', () => {
  it('renders nothing outside the native app', () => {
    const { container } = renderInApp(<BiometricLayer auth={authOf()} native={false} />)
    expect(container.innerHTML).toBe('')
  })

  it('offers the lock once after sign-in, and switching it on needs the device to prove it can unlock', async () => {
    const auth = authOf({ authenticate: vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true) })
    renderInApp(<BiometricLayer auth={auth} native />)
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
    renderInApp(<BiometricLayer auth={authOf()} native />)
    fireEvent.click(await screen.findByTestId('biometrie-angebot-ablehnen'))
    await waitFor(() => expect(screen.queryByTestId('biometrie-angebot')).toBeNull())
    expect(readBiometricOffered()).toBe(true)
    expect(readBiometricLock()).toBe(false)
  })

  it('makes no offer when the device cannot do biometrics, when it was offered before, or when nobody is signed in', async () => {
    const unavailable = authOf({ isAvailable: vi.fn(async () => false) })
    renderInApp(<BiometricLayer auth={unavailable} native />)
    await waitFor(() => expect(unavailable.isAvailable).toHaveBeenCalled())
    expect(screen.queryByTestId('biometrie-angebot')).toBeNull()
    cleanup()

    const offeredBefore = authOf()
    renderInApp(<BiometricLayer auth={offeredBefore} native />)
    fireEvent.click(await screen.findByTestId('biometrie-angebot-ablehnen'))
    cleanup()
    const again = authOf()
    renderInApp(<BiometricLayer auth={again} native />)
    await act(async () => {})
    expect(again.isAvailable).not.toHaveBeenCalled()
    cleanup()

    forgetBiometricChoice()
    session.status = 'signed-out'
    const signedOut = authOf()
    renderInApp(<BiometricLayer auth={signedOut} native />)
    await act(async () => {})
    expect(signedOut.isAvailable).not.toHaveBeenCalled()
  })

  it('starts locked at a cold start with the lock on, asks by itself, and opens once the biometrics pass', async () => {
    writeBiometricLock(true)
    const auth = authOf()
    renderInApp(<BiometricLayer auth={auth} native />)
    await waitFor(() => expect(auth.authenticate).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(screen.queryByTestId('biometrie-sperre')).toBeNull())
  })

  it('stays locked and says so when the biometrics fail, and tries again on a tap', async () => {
    writeBiometricLock(true)
    const auth = authOf({ authenticate: vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true) })
    renderInApp(<BiometricLayer auth={auth} native />)
    await screen.findByTestId('biometrie-sperre-fehler')
    expect(screen.getByTestId('biometrie-sperre')).toBeTruthy()

    fireEvent.click(screen.getByTestId('biometrie-entsperren'))
    await waitFor(() => expect(screen.queryByTestId('biometrie-sperre')).toBeNull())
    expect(auth.authenticate).toHaveBeenCalledTimes(2)
  })
})
