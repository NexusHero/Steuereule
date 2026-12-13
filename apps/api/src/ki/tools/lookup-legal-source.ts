import { ADVISOR_LEGAL_SOURCES, adviceEvidenceForNorm } from '@steuereule/core'
import { normalizeSourceId, OWL_SOURCE_KEY_SET } from '../advisor-safety.js'
import { TOOL_ARG_SCHEMAS } from '../advisor-tools.js'
import { toolHandler } from './tool-call-context.js'

export const lookupLegalSourceTool = toolHandler(['lookup_legal_source'], (_call, ctx) => {
  const lookupArgs = ctx.parseArgs(TOOL_ARG_SCHEMAS.lookup_legal_source)
  if (lookupArgs === null) return
  if (!OWL_SOURCE_KEY_SET.has(lookupArgs.sourceId)) {
    ctx.answer({ ok: false, error: 'Unbekannte Quelle. Keine Ersatzfundstelle verwenden.' })
    return
  }
  const year = ctx.request.digest.taxYear
  if (year === 2022 && lookupArgs.sourceId === 'estg-4-5-6c') {
    ctx.answer({ ok: false, error: 'Nr. 6c galt 2022 noch nicht.', applicable: adviceEvidenceForNorm(year, '4') })
    return
  }
  const sourceId = normalizeSourceId(lookupArgs.sourceId)
  ctx.turn.sources.push(sourceId)
  const source = ADVISOR_LEGAL_SOURCES[sourceId]
  if (year === 2022 && sourceId === 'estg-9-1') {
    ctx.answer({ ok: true, source: { ...source, summary: 'Werbungskosten für 2022 mit dem damaligen Pauschbetrag vergleichen.' }, applicable: adviceEvidenceForNorm(year, '9a') })
    return
  }
  ctx.answer({ ok: true, source })
})
