// ADR-0126 §6 — the counter sends the active minutes of the tax year in view once a minute, only for a
// signed-in user who has not switched it off, and sends what is left before the year changes.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { server } from '../../../test/test-msw-server'
import { renderHookWithQuery } from '../../../test/test-render'
import { REPORT_INTERVAL_MS, useActiveTimeCounter } from './useActiveTimeCounter'

const MIN = 60_000
const total = (reports: ReadonlyArray<{ year: string; minutes: number }>, year: string) => reports.filter((r) => r.year === year).reduce((sum, r) => sum + r.minutes, 0)

function recordReports() {
  const reports: Array<{ year: string; minutes: number }> = []
  server.use(
    http.post('*/v1/steuerjahre/:jahr/aktive-zeit', async ({ request, params }) => {
      reports.push({ year: String(params.jahr), ...((await request.json()) as { minutes: number }) })
      return new HttpResponse(null, { status: 204 })
    }),
  )
  return reports
}

/** Clicks once a minute for `minutes` minutes on the window, as a user working in the app. */
function work(minutes: number) {
  for (let i = 0; i <= minutes; i++) {
    window.dispatchEvent(new Event('pointerdown'))
    if (i < minutes) vi.advanceTimersByTime(MIN)
  }
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setInterval', 'clearInterval', 'Date'] })
})
afterEach(() => {
  vi.useRealTimers()
})

describe('useActiveTimeCounter', () => {
  it('sends the minutes worked for the tax year in view once a minute', async () => {
    const reports = recordReports()
    const { client } = renderHookWithQuery(({ year }: { year: number }) => useActiveTimeCounter(year, true), { initialProps: { year: 2026 } })
    await waitFor(() => expect(client.getQueryData(['/v1/aktive-zeit'])).toBeTruthy())
    act(() => work(3))
    act(() => {
      vi.advanceTimersByTime(REPORT_INTERVAL_MS)
    })
    await waitFor(() => expect(total(reports, '2026')).toBe(3))
    expect(reports.every((r) => r.minutes >= 1 && r.minutes <= 5)).toBe(true)
  })

  it('sends what was counted before the tax year changes', async () => {
    const reports = recordReports()
    const { client, rerender } = renderHookWithQuery(({ year }: { year: number }) => useActiveTimeCounter(year, true), { initialProps: { year: 2026 } })
    await waitFor(() => expect(client.getQueryData(['/v1/aktive-zeit'])).toBeTruthy())
    act(() => work(2))
    rerender({ year: 2025 })
    await waitFor(() => expect(total(reports, '2026')).toBe(2))
    expect(total(reports, '2025')).toBe(0)
  })

  it('counts nothing when the user switched it off, is not signed in or is not on a work tab', async () => {
    const reports = recordReports()
    server.use(http.get('*/v1/aktive-zeit', () => HttpResponse.json({ tracking: false, years: [] })))
    const off = renderHookWithQuery(() => useActiveTimeCounter(2026, true))
    await waitFor(() => expect(off.client.getQueryData(['/v1/aktive-zeit'])).toBeTruthy())
    act(() => work(3))
    off.unmount()
    const guest = renderHookWithQuery(() => useActiveTimeCounter(2026, false))
    act(() => work(3))
    guest.unmount()
    act(() => {
      vi.advanceTimersByTime(REPORT_INTERVAL_MS)
    })
    expect(reports).toEqual([])
  })
})
