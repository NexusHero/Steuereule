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

// A dialog lies above the page: its panel is a step up, its cards another, and the veil is darker than the page.
describe.each(['light', 'dark'] as const satisfies readonly ThemeMode[])('the surfaces of a sheet in %s mode', (mode) => {
  const c = modeTokens(mode).color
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

  it('the panel is a raised surface, and a screen inside it paints the same ground', () => {
    open()
    expect(getComputedStyle(screen.getByRole('dialog')).backgroundColor).toBe(rgb(c.karte))
    expect(screen.getByTestId('ground').textContent).toBe(`${c.karte} ${c.karte}`)
  })

  it('a card inside it is a step further up', () => {
    open()
    expect(getComputedStyle(screen.getByTestId('card')).backgroundColor).toBe(rgb(c.karteHoch))
  })

  it('the veil behind it is never lighter than the page', () => {
    open()
    const veil = getComputedStyle(screen.getByTestId('sheet-backdrop')).backgroundColor
    expect(veil).toBe(rgb(c.schleier))
    expect(parseInt(c.schleier.slice(1, 3), 16)).toBeLessThan(parseInt(c.grund.slice(1, 3), 16))
  })
})
