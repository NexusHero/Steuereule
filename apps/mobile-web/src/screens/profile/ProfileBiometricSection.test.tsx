import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { renderInApp } from '../../../test/test-render'
import { ProfileBiometricSection } from './ProfileBiometricSection'
import { BIOMETRIC_LOCK_KEY, readBiometricLock } from '../../lib/native/biometricPreference'

beforeEach(() => localStorage.clear())

const auth = (over: Partial<{ isAvailable: boolean; authenticate: boolean }> = {}) => ({
  isAvailable: vi.fn(async () => over.isAvailable ?? true),
  authenticate: vi.fn(async () => over.authenticate ?? true),
})

describe('the biometric setting in the profile', () => {
  it('is absent in a browser', () => {
    renderInApp(<ProfileBiometricSection auth={auth()} native={false} />)
    expect(screen.queryByTestId('profil-biometrie')).toBeNull()
  })

  it('is absent on a device without enrolled biometrics', async () => {
    const a = auth({ isAvailable: false })
    renderInApp(<ProfileBiometricSection auth={a} native />)
    await waitFor(() => expect(a.isAvailable).toHaveBeenCalled())
    expect(screen.queryByTestId('profil-biometrie')).toBeNull()
  })

  it('turns the lock on only after the user passed the biometrics', async () => {
    const a = auth({ authenticate: false })
    renderInApp(<ProfileBiometricSection auth={a} native />)
    const toggle = await screen.findByRole('switch', { name: 'Sperre mit Face ID' })
    fireEvent.click(toggle)
    await waitFor(() => expect(a.authenticate).toHaveBeenCalled())
    expect(readBiometricLock()).toBe(false)

    a.authenticate.mockResolvedValue(true)
    fireEvent.click(toggle)
    await waitFor(() => expect(localStorage.getItem(BIOMETRIC_LOCK_KEY)).toBe('true'))
  })
})
