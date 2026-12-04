import { describe, expect, it, vi } from 'vitest'
import { act, waitFor } from '@testing-library/react'
import { QueryClient } from '@tanstack/react-query'
import { renderHookWithQuery } from '../../../test/test-render'
import { useStorePurchase } from './useStorePurchase'
import type { StorePurchaseFlow, StorePurchaseResult } from './storePurchase'

function flowOf(result: StorePurchaseResult, recovered = 0): StorePurchaseFlow & { buy: ReturnType<typeof vi.fn> } {
  return { price: vi.fn(async () => '34,99 €'), buy: vi.fn(async () => result), recover: vi.fn(async () => recovered) }
}

describe('useStorePurchase', () => {
  it('is inactive in a browser and asks the store nothing', () => {
    const flow = flowOf({ kind: 'confirmed' })
    const { result } = renderHookWithQuery(() => useStorePurchase(2025, 'standard', { flow, native: false }))
    expect(result.current.active).toBe(false)
    expect(flow.price).not.toHaveBeenCalled()
  })

  it('shows the price of the store product', async () => {
    const { result } = renderHookWithQuery(() => useStorePurchase(2025, 'standard', { flow: flowOf({ kind: 'confirmed' }), native: true }))
    await waitFor(() => expect(result.current.price).toBe('34,99 €'))
  })

  it('reads the unlock state again once the API confirmed the purchase', async () => {
    const client = new QueryClient()
    const invalidate = vi.spyOn(client, 'invalidateQueries')
    const { result } = renderHookWithQuery(() => useStorePurchase(2025, 'standard', { flow: flowOf({ kind: 'confirmed' }), native: true }), { client })
    await act(async () => result.current.buy())
    expect(result.current.state).toBe('confirmed')
    expect(invalidate).toHaveBeenCalled()
  })

  it.each([
    [{ kind: 'cancelled' }, 'cancelled'],
    [{ kind: 'pending' }, 'pending'],
    [{ kind: 'failed', reason: 'store' }, 'failed-store'],
    [{ kind: 'failed', reason: 'server' }, 'failed-server'],
  ] as const)('maps %j to the state "%s" and leaves the unlock alone', async (outcome, expected) => {
    const client = new QueryClient()
    const invalidate = vi.spyOn(client, 'invalidateQueries')
    const { result } = renderHookWithQuery(() => useStorePurchase(2025, 'standard', { flow: flowOf(outcome), native: true }), { client })
    await act(async () => result.current.buy())
    expect(result.current.state).toBe(expected)
    expect(invalidate).not.toHaveBeenCalled()
  })

  it('does not start a second purchase while one is running', async () => {
    let release: (r: StorePurchaseResult) => void = () => undefined
    const flow = flowOf({ kind: 'confirmed' })
    flow.buy.mockImplementation(() => new Promise<StorePurchaseResult>((resolve) => (release = resolve)))
    const { result } = renderHookWithQuery(() => useStorePurchase(2025, 'standard', { flow, native: true }))
    act(() => void result.current.buy())
    act(() => void result.current.buy())
    expect(flow.buy).toHaveBeenCalledTimes(1)
    await act(async () => release({ kind: 'cancelled' }))
  })

  it('delivers purchases an earlier run left with the store, then refreshes the unlock', async () => {
    const client = new QueryClient()
    const invalidate = vi.spyOn(client, 'invalidateQueries')
    renderHookWithQuery(() => useStorePurchase(2025, 'standard', { flow: flowOf({ kind: 'confirmed' }, 1), native: true }), { client })
    await waitFor(() => expect(invalidate).toHaveBeenCalled())
  })
})
