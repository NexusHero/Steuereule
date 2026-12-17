import { taxWire } from '@steuereule/core'
import { toolHandler } from './tool-call-context.js'

/** The Verlauf's analyses of the Bescheid years (ADR-0126 §8): the figures the Verlauf shows, never the owl's own. */
export const readHistoryAnalysisTool = toolHandler(['read_history_analysis'], async (_call, ctx) => {
  if (!ctx.request.readHistoryAnalysis) {
    ctx.answer({ ok: false, error: 'HISTORY_UNAVAILABLE: Die Auswertungen des Verlaufs sind hier nicht verfügbar. Nenne keine Zahl daraus.' })
    return
  }
  try {
    const reading = await ctx.request.readHistoryAnalysis()
    const display = taxWire.toResponse('/v1/verlauf', reading, false)
    ctx.answer({ ok: true, ...display as object })
  } catch {
    ctx.answer({ ok: false, error: 'HISTORY_UNAVAILABLE: Der Verlauf lässt sich gerade nicht lesen. Nenne keine Zahl daraus.' })
  }
})
