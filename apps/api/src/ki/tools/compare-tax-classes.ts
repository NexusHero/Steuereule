import { isChurchTaxFactor } from '@steuereule/core'
import { compareTaxClassesForAdvisor } from '../advisor-tax-classes.js'
import { TOOL_ARG_SCHEMAS } from '../advisor-tools.js'
import { toolHandler } from './tool-call-context.js'

/** III/V, V/III, IV/IV and IV/IV with factor for two gross wages, from the core the app's calculator reads (#651). */
export const compareTaxClassesTool = toolHandler(['compare_tax_classes'], (_call, ctx) => {
  const raw = ctx.parseArgs(TOOL_ARG_SCHEMAS.compare_tax_classes)
  if (raw === null) return
  if (!isChurchTaxFactor(raw.churchTaxRateA) || !isChurchTaxFactor(raw.churchTaxRateB)) {
    ctx.answer({ ok: false, error: 'Der Kirchensteuersatz ist 0, 0.08 (Bayern, Baden-Württemberg) oder 0.09.' })
    return
  }
  ctx.answer(compareTaxClassesForAdvisor({ ...raw, churchTaxRateA: raw.churchTaxRateA, churchTaxRateB: raw.churchTaxRateB }))
})
