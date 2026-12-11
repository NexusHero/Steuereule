// Beside the side navigation a reading column starts on the overview's left edge instead of floating in the middle.
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { Text } from 'react-native'
import { BesideNavigation, RaisedSurface, ThemeProvider } from './ThemeProvider'
import { LAYOUT_BASE, layoutBesideNavigation } from './roles'
import { useTheme } from './useTheme'
import { FLOW_CONTENT_MAX_WIDTH, WIDE_CONTENT_MAX_WIDTH } from '../responsive/contentWidth'

/** Where a column's content box starts in a room of the given width. */
function leftEdge(style: { alignSelf?: unknown; marginLeft?: unknown; maxWidth?: unknown }, room: number): number {
  const width = Math.min(room, Number(style.maxWidth))
  return style.alignSelf === 'center' ? (room - width) / 2 : Number(style.marginLeft ?? 0)
}

function Probe() {
  const t = useTheme()
  const wide = t.layout.flow.wide
  return <Text testID="probe">{`${String(wide.alignSelf)} ${String(wide.marginLeft ?? 'none')} ${String(wide.maxWidth)}`}</Text>
}

describe('layoutBesideNavigation', () => {
  it.each([700, 960, 1060, 1700])('puts the reading column on the overview edge in a room of %d', (room) => {
    const beside = layoutBesideNavigation(LAYOUT_BASE, room)
    expect(leftEdge(beside.flow.wide, room)).toBe(leftEdge(beside.overview.wide, room))
    expect(beside.flow.wide.maxWidth).toBe(FLOW_CONTENT_MAX_WIDTH)
  })

  it('leaves the overview and the phone column as they are', () => {
    const beside = layoutBesideNavigation(LAYOUT_BASE, 1060)
    expect(beside.overview).toEqual(LAYOUT_BASE.overview)
    expect(beside.flow.narrow).toEqual(LAYOUT_BASE.flow.narrow)
    expect(beside.overview.wide.maxWidth).toBe(WIDE_CONTENT_MAX_WIDTH)
  })
})

describe('BesideNavigation', () => {
  it('moves the reading column to the start beside a rail', () => {
    render(<ThemeProvider><BesideNavigation room={1060}><Probe /></BesideNavigation></ThemeProvider>)
    expect(screen.getByTestId('probe').textContent).toBe('flex-start 50 560')
  })

  it('keeps the centred column without a rail', () => {
    render(<ThemeProvider><BesideNavigation room={null}><Probe /></BesideNavigation></ThemeProvider>)
    expect(screen.getByTestId('probe').textContent).toBe('center none 560')
  })

  it('keeps the centred column inside a sheet', () => {
    render(<ThemeProvider><BesideNavigation room={1060}><RaisedSurface><Probe /></RaisedSurface></BesideNavigation></ThemeProvider>)
    expect(screen.getByTestId('probe').textContent).toBe('center none 560')
  })
})
