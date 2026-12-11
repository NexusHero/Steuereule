// The picked key-figure tile has to be seen as picked in both modes (WCAG 1.4.11: 3:1 for the mark that says so).
import { describe, expect, it } from 'vitest'
import { modeTokens, type ThemeMode } from '@steuereule/tokens'
import type { UiTheme } from '@steuereule/ui'
import { kpiSelection } from './HistoryDevelopment'

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi! + 0.05) / (lo! + 0.05)
}
describe.each(['light', 'dark'] as const satisfies readonly ThemeMode[])('the picked key-figure tile in %s mode', (mode) => {
  const c = modeTokens(mode).color
  const picked = kpiSelection({ mode, color: c } as unknown as UiTheme)

  it('is outlined in the accent ink, readable against the page and against its own fill', () => {
    expect(picked.borderColor).toBe(c.funkeTinte)
    expect(contrast(picked.borderColor, c.grund)).toBeGreaterThanOrEqual(3)
    expect(contrast(picked.borderColor, picked.backgroundColor)).toBeGreaterThanOrEqual(3)
  })

  it('differs from a tile that is not picked by more than its fill', () => {
    expect(picked.borderColor).not.toBe(c.linie)
  })
})
