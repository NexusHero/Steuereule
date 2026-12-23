// ADR-0126 §6 — active time is counted where the return is worked on, not in the Verlauf or the profile.
import { describe, expect, it } from 'vitest'
import { isWorkTab } from './workTabs'

describe('isWorkTab', () => {
  it('counts the Cockpit, the owl and the receipts', () => {
    expect(['Cockpit', 'Owl', 'Receipts'].map(isWorkTab)).toEqual([true, true, true])
  })

  it('does not count the Verlauf and the profile', () => {
    expect(['History', 'Profile'].map(isWorkTab)).toEqual([false, false])
  })
})
