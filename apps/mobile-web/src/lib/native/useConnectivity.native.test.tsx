// Whether the device reaches the internet (ADR-0122 rule 10): optimistic first, then what the system says.
import { describe, expect, it, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'

const network = vi.hoisted(() => ({
  listener: null as null | ((state: { isConnected?: boolean; isInternetReachable?: boolean }) => void),
  removed: 0,
  first: vi.fn(async () => ({ isConnected: true, isInternetReachable: true }) as { isConnected?: boolean; isInternetReachable?: boolean }),
}))
vi.mock('expo-network', () => ({
  getNetworkStateAsync: network.first,
  addNetworkStateListener: (listener: typeof network.listener) => {
    network.listener = listener
    return { remove: () => (network.removed += 1) }
  },
}))

import { useConnectivity } from './useConnectivity.native'

describe('useConnectivity (native)', () => {
  it('is online until the system says otherwise, follows its changes and stops listening on unmount', async () => {
    network.first.mockResolvedValueOnce({ isConnected: false, isInternetReachable: false })
    const { result, unmount } = renderHook(() => useConnectivity())
    expect(result.current).toBe(true)
    await waitFor(() => expect(result.current).toBe(false))
    act(() => network.listener!({ isConnected: true }))
    expect(result.current).toBe(true)
    act(() => network.listener!({ isConnected: true, isInternetReachable: false }))
    expect(result.current).toBe(false)
    unmount()
    expect(network.removed).toBe(1)
  })

  it('stays online when the first reading fails, and ignores an answer after unmount', async () => {
    network.first.mockRejectedValueOnce(new Error('unknown'))
    const { result, unmount } = renderHook(() => useConnectivity())
    await Promise.resolve()
    expect(result.current).toBe(true)
    unmount()
    act(() => network.listener!({ isConnected: false }))
    expect(result.current).toBe(true)
  })
})
