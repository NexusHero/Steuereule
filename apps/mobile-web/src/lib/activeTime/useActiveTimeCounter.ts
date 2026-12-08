import { useCallback, useEffect, useRef } from 'react'
import { Platform } from 'react-native'
import { activeTimeControllerAdd, useActiveTimeControllerState } from '@steuereule/api-client'
import { ActiveTimeMeter } from './activeTimeMeter'

/** How often the counted minutes go to the server. */
export const REPORT_INTERVAL_MS = 60_000
const WEB_INPUT_EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const

/**
 * Counts the active minutes of a signed-in user for the tax year in view (ADR-0126 §6) and sends them once a
 * minute; only the sum per tax year is stored. Off when the user switched it off in Datenschutz. On the web the
 * inputs are read from the window; native passes the returned `onActivity` to the root view's touch capture.
 */
export function useActiveTimeCounter(taxYear: number, signedIn: boolean): { readonly onActivity: () => void } {
  const state = useActiveTimeControllerState({ query: { enabled: signedIn } })
  const tracking = signedIn && state.data?.data.tracking === true
  const meter = useRef(new ActiveTimeMeter())

  const report = useCallback(
    (year: number) => {
      const minutes = meter.current.take()
      // Best effort: a lost minute is not worth a retry loop or an error on screen.
      if (minutes > 0) void activeTimeControllerAdd(year, { minutes }).catch(() => undefined)
    },
    [],
  )

  useEffect(() => {
    if (!tracking) return undefined
    const current = meter.current
    const timer = setInterval(() => report(taxYear), REPORT_INTERVAL_MS)
    return () => {
      clearInterval(timer)
      // The minutes counted for this year go out before the year changes or the counter stops.
      report(taxYear)
      current.reset()
    }
  }, [tracking, taxYear, report])

  const onActivity = useCallback(() => {
    if (tracking) meter.current.input(Date.now())
  }, [tracking])

  useEffect(() => {
    if (!tracking || Platform.OS !== 'web' || typeof window === 'undefined') return undefined
    for (const name of WEB_INPUT_EVENTS) window.addEventListener(name, onActivity, { passive: true, capture: true })
    return () => {
      for (const name of WEB_INPUT_EVENTS) window.removeEventListener(name, onActivity, { capture: true })
    }
  }, [tracking, onActivity])

  return { onActivity }
}
