import { centsFromEuro } from '../common/cents'
import { describe, expect, it } from 'vitest'
import { prepaymentAdjustment, type PrepaymentNotice } from './prepayment-adjustment'
import { PREPAYMENT_ADJUSTMENT_DRAFT_BLANKS, prepaymentAdjustmentDraft } from './prepayment-adjustment-draft'

const NOTICE: PrepaymentNotice = { year: 2026, noticeDate: '2025-11-14', amountsEur: [centsFromEuro(2500), centsFromEuro(2500), centsFromEuro(2500), centsFromEuro(2500)] }

function proposal(expectedTax: { from: number; to: number }, today: string, notice: PrepaymentNotice = NOTICE) {
  const adjustment = prepaymentAdjustment({ notice, expectedTax: { from: centsFromEuro(expectedTax.from), to: centsFromEuro(expectedTax.to) }, today })
  if (adjustment.kind === 'none') throw new Error('expected a proposal')
  return adjustment
}

const REASONS = [
  { label: 'Gewinn aus selbständiger Arbeit 2026 laut meiner Buchführung', amountEur: centsFromEuro(21000) },
  { label: 'Einkünfte aus Vermietung 2026', amountEur: centsFromEuro(3400) },
]

describe('the draft of an application to adjust the prepayments', () => {
  it('a reduction: names the year, the notice and the new amount for each open date', () => {
    const letter = prepaymentAdjustmentDraft({ notice: NOTICE, adjustment: proposal({ from: 4200, to: 5100 }, '2026-04-01'), reasons: REASONS, today: '2026-04-01' })
    expect(letter).toContain('Antrag auf Herabsetzung der Einkommensteuer-Vorauszahlungen 2026 (§ 37 Abs. 3 EStG)')
    expect(letter).toContain('Vorauszahlungsbescheid vom 14.11.2025')
    expect(letter).toContain('\n01.04.2026\n')
    expect(letter).toMatch(/von bisher 10\.000\s€ auf 5\.100\s€ herabzusetzen/)
    expect(letter).toMatch(/- 10\.06\.2026: 866\s€ \(bisher 2\.500\s€\)/)
    expect(letter).toMatch(/- 10\.12\.2026: 868\s€ \(bisher 2\.500\s€\)/)
    expect(letter).not.toContain('10.03.2026:')
  })

  it('gives the reasons as the figures the app holds, and invents none', () => {
    const letter = prepaymentAdjustmentDraft({ notice: NOTICE, adjustment: proposal({ from: 4200, to: 5100 }, '2026-04-01'), reasons: REASONS, today: '2026-04-01' })
    expect(letter).toMatch(/zwischen 4\.200\s€ und 5\.100\s€/)
    expect(letter).toMatch(/- Gewinn aus selbständiger Arbeit 2026 laut meiner Buchführung: 21\.000\s€/)
    expect(letter).toMatch(/- Einkünfte aus Vermietung 2026: 3\.400\s€/)
  })

  it('an increase asks for it voluntarily', () => {
    const letter = prepaymentAdjustmentDraft({ notice: NOTICE, adjustment: proposal({ from: 13000, to: 15000 }, '2026-07-20'), reasons: [], today: '2026-07-20' })
    expect(letter).toContain('Antrag auf Erhöhung der Einkommensteuer-Vorauszahlungen 2026 (§ 37 Abs. 3 EStG)')
    expect(letter).toMatch(/freiwillig von bisher 10\.000\s€ auf 13\.000\s€ zu erhöhen/)
  })

  it('below 400 € asks to set no prepayments and to pay back what was paid', () => {
    const letter = prepaymentAdjustmentDraft({ notice: NOTICE, adjustment: proposal({ from: 0, to: 300 }, '2026-07-20'), reasons: [], today: '2026-07-20' })
    expect(letter).toMatch(/auf 0\s€ herabzusetzen/)
    expect(letter).toContain('§ 37 Abs. 5 EStG')
    expect(letter).toContain('bereits gezahlten Vorauszahlungen')
  })

  it('leaves name, addresses, tax number, proof and signature blank, and the notice date when not entered', () => {
    const letter = prepaymentAdjustmentDraft({ notice: { ...NOTICE, noticeDate: null }, adjustment: proposal({ from: 4200, to: 5100 }, '2026-04-01'), reasons: [], today: '2026-04-01' })
    for (const blank of PREPAYMENT_ADJUSTMENT_DRAFT_BLANKS) expect(letter).toContain(blank)
    expect(letter).toContain('Vorauszahlungsbescheid vom [Datum des Vorauszahlungsbescheids]')
  })
})
