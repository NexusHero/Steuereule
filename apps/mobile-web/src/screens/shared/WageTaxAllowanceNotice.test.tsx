// #650 — the Freibetrag of § 39a EStG in the cockpit, against the generated `useWageTaxAllowanceController*`
// hooks and `GET/PUT/DELETE /v1/steuerjahre/:jahr/lohnsteuer-freibetrag`, MSW-mocked to the contract.
// Contract: under the Antragsgrenze nothing is offered; with a Freibetrag the duty to file is said before
// the application, next to the amount.
import { describe, expect, it } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import type { WageTaxAllowanceDto } from '@steuereule/api-client'
import { renderWithQuery } from '../../../test/test-render'
import { server } from '../../../test/test-msw-server'
import { WageTaxAllowanceNotice } from './WageTaxAllowanceNotice'
import { confirmAction } from '../../../test/test-confirm'

const URL = '*/v1/steuerjahre/2026/lohnsteuer-freibetrag'

const suggestion: WageTaxAllowanceDto = {
  state: 'vorschlag',
  taxYear: 2026,
  basisYear: 2025,
  basis: 'vorjahr',
  window: { from: '2025-11-01', to: '2026-11-30' },
  recorded: null,
  testedEur: 6770,
  limitEur: 600,
  annualEur: 6770,
  parts: { workExpensesEur: 6770, specialExpensesEur: 0, extraordinaryBurdensEur: 0, disabilityEur: 0, negativeIncomeEur: 0, childrenEur: 0 },
  perPerson: [{ annualEur: 6770, monthlyEur: 752.22 }],
  firstMonth: 4,
  months: 9,
  validThroughYear: 2027,
  mandatoryFiling: 'ja',
  monthly: { from: 218.4, to: 221.7 },
  annual: { from: 1965.6, to: 1995.3 },
}

describe('WageTaxAllowanceNotice', () => {
  it('names the monthly range, the month it starts, the basis and the duty to file before the application', () => {
    renderWithQuery(<WageTaxAllowanceNotice year={2026} allowance={suggestion} />)
    expect(screen.getByTestId('freibetrag-wirkung').textContent).toBe('Mit einem Freibetrag hättest du ab April etwa 218\u00a0€ bis 222\u00a0€ mehr im Monat, statt das Geld erst mit der Erstattung 2027 zurückzubekommen.')
    expect(screen.getByTestId('freibetrag-grundlage').textContent).toBe('Jahresfreibetrag 6.770\u00a0€, gerechnet aus deinen Angaben für 2025. Er gilt für 2026 und 2027.')
    expect(screen.getByTestId('freibetrag-pflicht').textContent).toBe('Mit dem Freibetrag musst du für jedes Jahr, in dem er gilt, eine Steuererklärung abgeben (§ 46 Abs. 2 Nr. 4 EStG).')
    expect(screen.getByTestId('freibetrag-antrag').textContent).toContain('bis 30.11.2026')
  })

  it('says a single amount when the range has one value', () => {
    renderWithQuery(<WageTaxAllowanceNotice year={2026} allowance={{ ...suggestion, monthly: { from: 220, to: 220 } }} />)
    expect(screen.getByTestId('freibetrag-wirkung').textContent).toContain('etwa 220\u00a0€ mehr im Monat')
  })

  it('says that the duty depends on the wage when the wage is not known', () => {
    renderWithQuery(<WageTaxAllowanceNotice year={2026} allowance={{ ...suggestion, mandatoryFiling: 'unklar' }} />)
    expect(screen.getByTestId('freibetrag-pflicht').textContent).toBe('Ob du mit dem Freibetrag eine Steuererklärung abgeben musst, hängt von deinem Arbeitslohn ab (§ 46 Abs. 2 Nr. 4 EStG).')
  })

  it.each(['unter-grenze', 'keine-grundlage', 'frist-noch-nicht', 'jahr-ohne-parameter'] as const)('offers nothing in the state %s', (state) => {
    const { annualEur: _annual, monthly: _monthly, ...rest } = suggestion
    renderWithQuery(<WageTaxAllowanceNotice year={2026} allowance={{ ...rest, state }} />)
    expect(screen.queryByTestId('freibetrag-hinweis')).toBeNull()
  })

  it('remembers the application the user marks', async () => {
    let put = false
    server.use(
      http.put(URL, () => {
        put = true
        return HttpResponse.json({ ...suggestion, recorded: { taxYear: 2026, validThroughYear: 2027, mandatoryFiling: 'ja', appliedOn: '2026-03-10', expiresAfterThisYear: false } })
      }),
    )
    renderWithQuery(<WageTaxAllowanceNotice year={2026} allowance={suggestion} />)
    fireEvent.click(screen.getByTestId('freibetrag-beantragt'))
    expect((await screen.findByTestId('freibetrag-status')).textContent).toBe('Gespeichert: Die App merkt sich den Freibetrag und erinnert dich an die Erklärung.')
    expect(put).toBe(true)
  })

  it('shows a recorded application with its years, the duty and the reminder in its last year, and takes it back', async () => {
    let deleted = false
    server.use(
      http.delete(URL, () => {
        deleted = true
        return HttpResponse.json({ ...suggestion, recorded: null })
      }),
    )
    const recorded = { taxYear: 2026, validThroughYear: 2026, mandatoryFiling: 'ja' as const, appliedOn: '2026-01-15', expiresAfterThisYear: true }
    renderWithQuery(<WageTaxAllowanceNotice year={2026} allowance={{ ...suggestion, state: 'jahr-ohne-parameter', recorded }} />)
    expect(screen.getByTestId('freibetrag-erfasst').textContent).toBe('Freibetrag beantragt am 15.01.2026, gilt bis Ende 2026.')
    expect(screen.getByTestId('freibetrag-pflicht').textContent).toContain('eine Steuererklärung abgeben')
    expect(screen.getByTestId('freibetrag-auslauf').textContent).toBe('Er läuft Ende 2026 aus. Für 2027 kannst du ihn ab dem 1. November neu beantragen.')
    fireEvent.click(screen.getByTestId('freibetrag-zuruecknehmen'))
    confirmAction('wageTaxAllowanceForget')
    expect((await screen.findByTestId('freibetrag-status')).textContent).toBe('Der Freibetrag ist nicht mehr vermerkt.')
    expect(deleted).toBe(true)
  })
})
