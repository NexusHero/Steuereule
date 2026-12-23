// The shell beyond the phone (Graphit): on a desktop-wide window the tabs are a rail with the brand on the
// left edge, on a tablet-wide one a narrow rail; the screen keeps that room free, and everything the bar
// does (switching, hiding for a sheet) the rail does too.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import * as ReactNative from 'react-native'
import { SIDE_NAV_COMPACT_WIDTH, SIDE_NAV_WIDTH } from '@steuereule/ui'
import { http, HttpResponse } from 'msw'
import { server } from '../../test/test-msw-server'
import { currentRoute, renderShell, signedIn } from './navigationTestKit'
import { owlAnswerArrived, resetOwlUnread } from '../screens/advisor/owlUnread'

vi.mock('../screens/cockpit/CockpitScreen', async () => ({ CockpitScreen: (await import('../../test/stubs/stubScreen')).stubScreen('cockpit') }))
vi.mock('../screens/capital/CapitalScreen', async () => ({ CapitalScreen: (await import('../../test/stubs/stubScreen')).stubScreen('capital') }))
vi.mock('../screens/history/HistoryScreen', async () => ({ HistoryScreen: (await import('../../test/stubs/stubScreen')).stubScreen('history') }))
vi.mock('../screens/ProfileScreen', async () => ({ ProfileScreen: (await import('../../test/stubs/stubScreen')).stubScreen('profile') }))
vi.mock('../screens/PrivacyScreen', async () => ({ PrivacyScreen: (await import('../../test/stubs/stubScreen')).stubScreen('privacy') }))
vi.mock('../screens/advisor/OwlModeScreen', async () => ({ OwlModeScreen: (await import('../../test/stubs/stubScreen')).stubScreen('owl') }))
vi.mock('../screens/receipts/ReceiptsScreen', async () => ({ ReceiptsScreen: (await import('../../test/stubs/stubScreen')).stubScreen('receipts') }))

function windowWidth(width: number) {
  vi.spyOn(ReactNative, 'useWindowDimensions').mockReturnValue({ width, height: 900, scale: 1, fontScale: 1 } as ReactNative.ScaledSize)
}

const openView = async (path: string) => {
  const view = renderShell(path)
  await screen.findAllByTestId(/^stub-/)
  return view
}
const open = async (path: string) => void (await openView(path))

beforeEach(() => {
  signedIn()
  sessionStorage.clear()
})
afterEach(() => {
  // The shell goes first: it reads the window size through the mock and listens to the owl's state.
  cleanup()
  vi.restoreAllMocks()
  resetOwlUnread()
})

describe('the shell at desktop width', () => {
  it('shows the tabs as a rail with the brand, not as the floating bar', async () => {
    windowWidth(1440)
    await open('/app')
    const rail = screen.getByTestId('app-seitennavigation')
    expect(getComputedStyle(rail).width).toBe(`${SIDE_NAV_WIDTH}px`)
    expect(rail.textContent).toContain('SteuerEule')
    expect(screen.getByRole('tablist').getAttribute('aria-orientation')).toBe('vertical')
    expect(screen.getAllByRole('tab').map((el) => el.textContent)).toEqual(['Cockpit', 'Eule', 'Belege', 'Verlauf', 'Profil'])
  })

  it('keeps the rail’s room free on the left of the screen and none under it', async () => {
    windowWidth(1440)
    await open('/app')
    const scene = screen.getByTestId('stub-cockpit-props').closest('[style*="padding-left"]') as HTMLElement
    expect(scene.style.paddingLeft).toBe(`${SIDE_NAV_WIDTH}px`)
    expect(scene.style.paddingBottom).toBe('0px')
  })

  it('switches tabs from the rail and marks the picked one', async () => {
    windowWidth(1440)
    await open('/app')
    fireEvent.click(screen.getByRole('tab', { name: 'Verlauf' }))
    await waitFor(() => expect(currentRoute().name).toBe('HistoryHome'))
    expect(screen.getByRole('tab', { name: 'Verlauf' }).getAttribute('aria-current')).toBe('page')
    expect(screen.getByRole('tab', { name: 'Cockpit' }).getAttribute('aria-current')).toBeNull()
  })

  // #682: a rail that changes width between tabs moves the page under the pointer; the owl keeps the full rail.
  it('keeps the full rail on the owl’s tab, so the page does not jump between tabs', async () => {
    windowWidth(1440)
    await open('/app')
    fireEvent.click(screen.getByRole('tab', { name: 'Eule' }))
    await waitFor(() => expect(currentRoute().name).toBe('Owl'))
    const rail = screen.getByTestId('app-seitennavigation')
    expect(getComputedStyle(rail).width).toBe(`${SIDE_NAV_WIDTH}px`)
    expect(rail.textContent).toContain('SteuerEule')
    const scene = screen.getByTestId('stub-owl-props').closest('[style*="padding-left"]') as HTMLElement
    expect(scene.style.paddingLeft).toBe(`${SIDE_NAV_WIDTH}px`)
  })

  // The rail keeps its room, so the page behind the sheet stays where it was; it is out of reach, as the bar is.
  it('stays under the veil of a sheet, out of reach', async () => {
    windowWidth(1440)
    renderShell({ routes: [{ name: 'Cockpit', state: { routes: [{ name: 'CockpitHome' }, { name: 'Capital', params: { year: 2025 } }] } }] } as never)
    await screen.findByTestId('stub-capital-props')
    const rail = screen.getByTestId('app-seitennavigation')
    expect(rail.getAttribute('aria-hidden')).toBe('true')
    expect(getComputedStyle(rail).pointerEvents).toBe('none')
    expect(screen.queryByRole('tablist')).toBeNull()
    for (const tab of rail.querySelectorAll('[role="tab"]')) expect(tab.getAttribute('tabindex')).toBe('-1')
    const scene = screen.getByTestId('stub-capital-props').closest('[style*="padding-left"]') as HTMLElement
    expect(scene.style.paddingLeft).toBe(`${SIDE_NAV_WIDTH}px`)
  })

  it.each([834, 1440])('keeps the rail beside a page below the profile at %i px, and its room free', async (width) => {
    windowWidth(width)
    await open('/app/profil/datenschutz')
    expect(screen.getByTestId('stub-privacy')).toBeTruthy()
    const rail = screen.getByTestId('app-seitennavigation')
    expect(rail.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toContain('Profil')
    fireEvent.click(screen.getByRole('tab', { name: 'Cockpit' }))
    await waitFor(() => expect(currentRoute().name).toBe('CockpitHome'))
  })

  it('hides the bar on a phone for a page below the profile: it would lie on the page', async () => {
    windowWidth(390)
    await open('/app/profil/datenschutz')
    expect(screen.getByTestId('stub-privacy')).toBeTruthy()
    expect(screen.queryByRole('tablist')).toBeNull()
  })

  it('stays the floating bar on a phone', async () => {
    windowWidth(390)
    await open('/app')
    expect(screen.queryByTestId('app-seitennavigation')).toBeNull()
    expect(screen.getByRole('tablist').getAttribute('aria-orientation')).toBeNull()
  })
})

// The chat keeps running while the user is on another tab. When its answer arrives there, the owl's entry
// says so, in the bar and in the rail, until the owl is opened.
describe.each([390, 834, 1440])('an answer of the owl that arrived elsewhere, at %i px', (width) => {
  it('marks the owl’s entry and is read by opening the owl', async () => {
    windowWidth(width)
    await open('/app')
    expect(screen.queryByTestId('tab-badge')).toBeNull()

    act(() => owlAnswerArrived())
    const owl = screen.getByRole('tab', { name: 'Eule, neue Antwort' })
    expect(owl.querySelector('[data-testid="tab-badge"]')).not.toBeNull()

    fireEvent.click(owl)
    await waitFor(() => expect(currentRoute().name).toBe('Owl'))
    await waitFor(() => expect(screen.queryByTestId('tab-badge')).toBeNull())
    expect(screen.getByRole('tab', { name: 'Eule' })).toBeTruthy()
  })

  it('does not mark an answer the user is watching arrive', async () => {
    windowWidth(width)
    await open('/app/eule')
    act(() => owlAnswerArrived())
    expect(screen.queryByTestId('tab-badge')).toBeNull()
  })
})

// What stays unread across a reload the server keeps, per conversation: the mark is there on a fresh visit.
describe.each([390, 1440])('an answer the server kept as unread, at %i px', (width) => {
  const conversation = (unread: boolean) => ({ id: 'c1', title: 'Fortbildung', createdAt: '2026-11-27T10:00:00.000Z', lastUsedAt: '2026-11-27T10:00:00.000Z', answering: false, chatModel: null, unread })
  const serve = (unread: boolean) => server.use(http.get('*/v1/steuerjahre/:jahr/advisor/conversations', () => HttpResponse.json([conversation(unread)], { status: 200 })))

  it('marks the owl’s entry on a fresh visit, without an answer arriving', async () => {
    windowWidth(width)
    serve(true)
    await open('/app')
    expect(await screen.findByRole('tab', { name: 'Eule, neue Antwort' })).toBeTruthy()
  })

  it('shows no mark on the owl’s own screen, and none when nothing is unread', async () => {
    windowWidth(width)
    serve(true)
    await open('/app/eule')
    await waitFor(() => expect(currentRoute().name).toBe('Owl'))
    expect(screen.queryByTestId('tab-badge')).toBeNull()
  })

  it('marks nothing when the server holds nothing unread, or cannot be asked', async () => {
    windowWidth(width)
    serve(false)
    const first = await openView('/app')
    expect(screen.queryByTestId('tab-badge')).toBeNull()
    first.unmount()
    server.use(http.get('*/v1/steuerjahre/:jahr/advisor/conversations', () => HttpResponse.json({ message: 'down' }, { status: 500 })))
    await open('/app')
    expect(screen.queryByTestId('tab-badge')).toBeNull()
  })
})

describe('the shell at tablet width', () => {
  it.each([768, 1024])('shows a narrow rail at %i px: the owl without the name, all five tabs', async (width) => {
    windowWidth(width)
    await open('/app')
    const rail = screen.getByTestId('app-seitennavigation')
    expect(getComputedStyle(rail).width).toBe(`${SIDE_NAV_COMPACT_WIDTH}px`)
    expect(rail.textContent).not.toContain('SteuerEule')
    // The owl alone carries the name, as an image; never as a label on a plain group.
    expect(screen.getByRole('img', { name: 'SteuerEule' })).toBeTruthy()
    expect(rail.querySelector('[aria-label]:not([role])')).toBeNull()
    expect(screen.getAllByRole('tab').map((el) => el.textContent)).toEqual(['Cockpit', 'Eule', 'Belege', 'Verlauf', 'Profil'])
    const scene = screen.getByTestId('stub-cockpit-props').closest('[style*="padding-left"]') as HTMLElement
    expect(scene.style.paddingLeft).toBe(`${SIDE_NAV_COMPACT_WIDTH}px`)
    expect(scene.style.paddingBottom).toBe('0px')
  })

  it('switches tabs from the narrow rail', async () => {
    windowWidth(820)
    await open('/app')
    fireEvent.click(screen.getByRole('tab', { name: 'Belege' }))
    await waitFor(() => expect(currentRoute().name).toBe('Receipts'))
    expect(screen.getByRole('tab', { name: 'Belege' }).getAttribute('aria-current')).toBe('page')
  })
})
