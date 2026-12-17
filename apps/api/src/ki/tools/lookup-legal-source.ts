import { ADVISOR_LEGAL_SOURCES, adviceEvidenceForNorm, legalSourceForYear, sourceApplies } from '@steuereule/core'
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
  const sourceId = normalizeSourceId(lookupArgs.sourceId)
  const source = legalSourceForYear(ADVISOR_LEGAL_SOURCES[sourceId], year)
  const applicable = source.evidenceParagraph ? adviceEvidenceForNorm(year, source.evidenceParagraph) : null
  if (!sourceApplies(source, year)) {
    ctx.answer({ ok: false, error: 'Diese Quelle gilt nicht im angefragten Jahr.', year, applicable })
    return
  }
  ctx.turn.sources.push(sourceId)
  ctx.answer({ ok: true, source, ...(applicable ? { applicable } : {}) })
})
