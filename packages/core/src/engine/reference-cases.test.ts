import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { incomeTax, soliExemptionLimits, solidaritaetszuschlag } from '../math/tarif'
import { tradeTaxReturn, type TradeTaxReturnInput } from '../domains/business/trade-tax'
import { withSpecialTariffs } from '../domains/business/special-tariffs'
import { estimateMarriedCouple, type MarriedEstimateInput } from './married-estimate'
import {
  homeOfficeAllowance,
  taxEstimateCrossBorder,
  taxEstimateEmployee,
  taxEstimatePensioner,
  taxEstimateSelfEmployed,
  type CrossBorderEstimateInput,
  type EmployeeEstimateInput,
  type PensionerEstimateInput,
  type SelfEmployedEstimateInput,
} from './tax-estimate'

/**
 * Reviewer kit (docs/tax/reference-cases.html): complete synthetic cases with the core's result line by line.
 *
 * Until a Steuerberater has reviewed a case (`reviewed: false`), its `result` is a REGRESSION baseline: it records
 * what the core computes today, so any change shows up here, but it is not verified truth. A reviewer corrects the
 * values that are wrong and sets `reviewed: true` with their name; from then on a difference between the core and
 * the case is a finding about the core, never a reason to edit the case back.
 */

const here = path.dirname(fileURLToPath(import.meta.url))

type Range = { readonly from: number; readonly to: number }

/** The result lines a reviewer checks. Ranges are the estimate's own lower and upper ends. */
interface CaseResult {
  readonly totalIncomeEur?: number | undefined
  readonly taxableIncome: Range
  readonly tariffTax?: Range | undefined
  readonly incomeTax: Range
  readonly solidaritaetszuschlag: Range
  readonly churchTax: Range | string | null
  readonly childAllowanceUsed?: boolean | undefined
  readonly tradeTaxEur?: number | undefined
  readonly anrechnung: number | null
  readonly result: Range | null
}

interface ReferenceCase {
  readonly id: string
  readonly title: string
  readonly description: string
  readonly engine: 'employee' | 'married' | 'pensioner' | 'crossBorder' | 'selfEmployed' | 'specialTariff'
  readonly input: Record<string, unknown>
  readonly homeOfficeDays?: number
  readonly tradeTaxReturn?: TradeTaxReturnInput
  readonly norms: readonly string[]
  readonly result: CaseResult
  readonly reviewed: boolean
  readonly reviewer: string
  readonly reviewNote: string
}

const fixture = JSON.parse(readFileSync(path.join(here, '__fixtures__', 'reference-cases.json'), 'utf8')) as { readonly about: string; readonly cases: readonly ReferenceCase[] }

const church = (c: { readonly kind: string; readonly due?: Range } | undefined): Range | string | null =>
  c === undefined ? null : c.kind === 'spanne' && c.due ? c.due : c.kind

/** Runs the core for one case and reads off the lines of `CaseResult`. Only core calls, no arithmetic of its own. */
function compute(c: ReferenceCase): CaseResult {
  const year = Number(c.input['year'])
  if (c.engine === 'specialTariff') {
    const zvE = Number(c.input['zvEEur'])
    const method = c.input['method'] as 'fuenftel' | 'ermaessigt'
    const tax = withSpecialTariffs((z) => incomeTax(z, year), { extraordinary: { gainEur: Number(c.input['extraordinaryEur']), method } })(zvE)
    const soli = solidaritaetszuschlag(tax, soliExemptionLimits(year as 2025).single)
    return { taxableIncome: { from: zvE, to: zvE }, incomeTax: { from: tax, to: tax }, solidaritaetszuschlag: { from: soli, to: soli }, churchTax: null, anrechnung: null, result: null }
  }
  let tradeTaxEur: number | undefined
  let input = c.input
  if (c.engine === 'selfEmployed' && c.tradeTaxReturn) {
    const trade = tradeTaxReturn(c.tradeTaxReturn)
    tradeTaxEur = trade.tradeTaxEur
    const business = input['business'] as Record<string, unknown>
    input = { ...input, business: { ...business, tradeTax: [{ baseAmountEur: trade.baseAmountEur, tradeTaxEur: trade.tradeTaxEur }] } }
  }
  if (c.engine === 'employee' && c.homeOfficeDays) {
    input = { ...input, otherIncomeRelatedExpenses: Number(input['otherIncomeRelatedExpenses']) + homeOfficeAllowance(year, c.homeOfficeDays) }
  }
  if (c.engine === 'married') {
    const r = estimateMarriedCouple(input as unknown as MarriedEstimateInput)
    if (r.kind !== 'spanne') throw new Error(`${c.id}: no estimate`)
    return {
      totalIncomeEur: r.breakdown?.totalIncomeEur,
      taxableIncome: r.taxableIncome,
      tariffTax: r.breakdown?.tariffTax,
      incomeTax: r.incomeTax,
      solidaritaetszuschlag: r.solidaritaetszuschlag,
      churchTax: church(r.churchTax),
      childAllowanceUsed: r.childAllowanceUsed,
      anrechnung: r.anrechnung,
      result: r.result,
    }
  }
  const r =
    c.engine === 'employee'
      ? taxEstimateEmployee(input as unknown as EmployeeEstimateInput)
      : c.engine === 'pensioner'
        ? taxEstimatePensioner(input as unknown as PensionerEstimateInput)
        : c.engine === 'crossBorder'
          ? taxEstimateCrossBorder(input as unknown as CrossBorderEstimateInput)
          : taxEstimateSelfEmployed(input as unknown as SelfEmployedEstimateInput)
  if (r.kind !== 'spanne') throw new Error(`${c.id}: no estimate`)
  return {
    totalIncomeEur: r.breakdown?.totalIncomeEur,
    taxableIncome: r.taxableIncome,
    tariffTax: r.breakdown?.tariffTax,
    incomeTax: r.incomeTax,
    solidaritaetszuschlag: r.solidaritaetszuschlag,
    churchTax: church(r.churchTax),
    ...(tradeTaxEur === undefined ? {} : { tradeTaxEur }),
    anrechnung: r.anrechnung,
    result: r.result,
  }
}

/** JSON has no `undefined`: compare what the case states with what the core gives, absent lines left out. */
const comparable = (r: CaseResult): Record<string, unknown> => JSON.parse(JSON.stringify(r)) as Record<string, unknown>

describe('reference cases for the Steuerberater review (engine/__fixtures__/reference-cases.json)', () => {
  it('holds 12 to 20 synthetic cases with unique ids, norms and a review state', () => {
    expect(fixture.cases.length).toBeGreaterThanOrEqual(12)
    expect(fixture.cases.length).toBeLessThanOrEqual(20)
    expect(new Set(fixture.cases.map((c) => c.id)).size).toBe(fixture.cases.length)
    for (const c of fixture.cases) {
      expect(c.norms.length, c.id).toBeGreaterThan(0)
      // A reviewed case names its reviewer; an unreviewed one has none.
      expect(c.reviewer.trim() !== '', c.id).toBe(c.reviewed)
    }
  })

  for (const c of fixture.cases.filter((x) => !x.reviewed)) {
    it(`REGRESSION baseline, not verified truth — ${c.id}: the core computes what it computed when the case was pinned`, () => {
      expect(comparable(compute(c))).toEqual(comparable(c.result))
    })
  }

  for (const c of fixture.cases.filter((x) => x.reviewed)) {
    it(`reviewed by ${c.reviewer} — ${c.id}: the core matches the reviewer's values`, () => {
      expect(comparable(compute(c))).toEqual(comparable(c.result))
    })
  }
})

