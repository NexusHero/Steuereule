import type { FunnelPath } from './KontoWandScreen'
import { preferenceStorage } from '../../lib/preferenceStorage'

/**
 * What the user chose in this browser session must survive leaving the app screen — registration and
 * onboarding are separate routes (finding F12 of the 2025 test run: the year fell back to 2026 and the
 * Grenzgänger path did not continue). Per-viewer convenience, never tax data: session storage, and for
 * the chosen year also local storage, so it is still chosen after the browser was closed (real-data
 * run 4: the cockpit fell back to the default year). Every access is guarded — private windows and blocked storage simply fall back to the defaults.
 */
const TAX_YEAR_KEY = 'steuereule.taxYear'
const PENDING_PATH_KEY = 'steuereule.pendingPath'
const RETURN_TO_KEY = 'steuereule.returnTo'
const PATHS: readonly FunnelPath[] = ['angestellte', 'ch', 'rente']

/** Native has no `sessionStorage`: what the user chose lives in memory for the run of the app, which is its session. */
const runMemory = new Map<string, string>()
const runStorage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> = {
  getItem: (key) => runMemory.get(key) ?? null,
  setItem: (key, value) => void runMemory.set(key, value),
  removeItem: (key) => void runMemory.delete(key),
}

function storage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null {
  try {
    return typeof sessionStorage === 'undefined' ? runStorage : sessionStorage
  } catch {
    return null // blocked in a browser: the defaults apply, as before
  }
}

function read(key: string): string | null {
  try {
    return storage()?.getItem(key) ?? null
  } catch {
    return null
  }
}

function write(key: string, value: string | null): void {
  try {
    const s = storage()
    if (!s) return
    if (value === null) s.removeItem(key)
    else s.setItem(key, value)
  } catch {
    // storage blocked or full — the in-memory state still works for this page
  }
}

function readDurable(key: string): string | null {
  try {
    return preferenceStorage.getItem(key)
  } catch {
    return null
  }
}

/** The year chosen in this tab, else the one last chosen on this device, else the default. */
export function rememberedTaxYear(fallback: number, years: readonly number[]): number {
  const inTab = Number(read(TAX_YEAR_KEY))
  if (years.includes(inTab)) return inTab
  const onDevice = Number(readDurable(TAX_YEAR_KEY))
  return years.includes(onDevice) ? onDevice : fallback
}

export function rememberTaxYear(year: number): void {
  write(TAX_YEAR_KEY, String(year))
  try {
    preferenceStorage.setItem(TAX_YEAR_KEY, String(year))
  } catch {
    // storage blocked or full — the tab's own memory still holds the year
  }
}

export function rememberedPendingPath(): FunnelPath | null {
  const stored = read(PENDING_PATH_KEY)
  return PATHS.find((p) => p === stored) ?? null
}

export function rememberPendingPath(path: FunnelPath | null): void {
  write(PENDING_PATH_KEY, path)
}

export function rememberedReturnTo(): string | null {
  const stored = read(RETURN_TO_KEY)
  return stored !== null && stored.startsWith('/app/') ? stored : null
}

export function rememberReturnTo(path: string | null): void {
  if (path === null) {
    write(RETURN_TO_KEY, null)
    return
  }
  if (path.startsWith('/app/')) {
    write(RETURN_TO_KEY, path)
  }
}
