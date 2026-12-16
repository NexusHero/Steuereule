import { taxWire } from '@steuereule/core'
import { toolHandler } from './tool-call-context.js'

const isRange = (value: object): value is { from: number; to: number } => {
  const keys = Object.keys(value)
  return keys.length === 2 && typeof (value as { from?: unknown }).from === 'number' && typeof (value as { to?: unknown }).to === 'number'
}

/**
 * The reading with every range under the owl's names for a euro range (`fromEur`, `toEur`), as in the other
 * tools. The answer check knows a figure by its key, and a bare `from` or `to` would name any number.
 */
function withEuroRanges(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withEuroRanges)
  if (value === null || typeof value !== 'object') return value
  if (isRange(value)) return { fromEur: value.from, toEur: value.to }
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, withEuroRanges(entry)]))
}

/** The preview of the running tax year (ADR-0129): the values the app shows, never the owl's own. */
export const readYearPreviewTool = toolHandler(['read_year_preview'], async (_call, ctx) => {
  if (!ctx.request.readYearPreview) {
    ctx.answer({ ok: false, error: 'PREVIEW_UNAVAILABLE: Die Vorschau des laufenden Jahres ist hier nicht verfügbar. Nenne keine Zahl daraus.' })
    return
  }
  try {
    const reading = await ctx.request.readYearPreview()
    const display = taxWire.toResponse(`/v1/steuerjahre/${reading.taxYear}/vorschau`, reading, false)
    ctx.answer({ ok: true, ...(withEuroRanges(display) as object) })
  } catch {
    ctx.answer({ ok: false, error: 'PREVIEW_UNAVAILABLE: Die Vorschau lässt sich gerade nicht lesen. Nenne keine Zahl daraus.' })
  }
})
