import { describe, expect, it } from 'vitest'
import { screen } from '@testing-library/react'
import { modeTokens, type ThemeMode } from '@steuereule/tokens'
import { Text } from 'react-native'
import { Card } from './Card'
import { Sheet } from './Sheet'
import { useTheme } from '../theme/useTheme'
import { renderUi } from '../test-utils'

function rgb(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  return `rgb(${r}, ${g}, ${b})`
}

/** What a screen inside the sheet paints as its ground. */
function GroundProbe() {
  const t = useTheme()
  return <Text testID="ground">{`${t.color.grund} ${String(t.layout.flow.narrow.backgroundColor)}`}</Text>
}

// A dialog lies above the page: white in light mode, a step up in dark mode; the veil is darker than the page.
describe.each(['light', 'dark'] as const satisfies readonly ThemeMode[])('the surfaces of a sheet in %s mode', (mode) => {
  const c = modeTokens(mode).color
  const panel = mode === 'dark' ? c.karte : c.grund
  const open = () =>
    renderUi(
      <Sheet onClose={() => {}}>
        <GroundProbe />
        <Card testID="card">
          <Text>Inhalt</Text>
        </Card>
      </Sheet>,
      { mode },
    )

  it('the panel is white in light mode and a step up in dark mode, and a screen inside it paints the same ground', () => {
    open()
    expect(getComputedStyle(screen.getByRole('dialog')).backgroundColor).toBe(rgb(panel))
    expect(screen.getByTestId('ground').textContent).toBe(`${panel} ${panel}`)
  })

  it('a card inside it stands off the panel: by its hairline in light mode, by a lighter surface in dark mode', () => {
    open()
    const card = getComputedStyle(screen.getByTestId('card'))
    expect(card.backgroundColor).toBe(rgb(c.karteHoch))
    expect(card.borderTopColor).toBe(rgb(c.linieWeich))
    expect(parseFloat(card.borderTopWidth)).toBeGreaterThan(0)
    if (mode === 'dark') expect(c.karteHoch).not.toBe(panel)
    else expect(c.linieWeich).not.toBe(panel)
  })

  it('the veil behind it is never lighter than the page', () => {
    open()
    const veil = getComputedStyle(screen.getByTestId('sheet-backdrop')).backgroundColor
    expect(veil).toBe(rgb(c.schleier))
    expect(parseInt(c.schleier.slice(1, 3), 16)).toBeLessThan(parseInt(c.grund.slice(1, 3), 16))
  })
})
