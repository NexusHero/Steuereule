// ADR-0101 §22: what the book and the year before already hold is shown and taken, not typed again.
import { describe, it, expect } from 'vitest'
import { screen, fireEvent, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { server } from '../../../test/test-msw-server'
import { BASE_PROFILE, BASE_URL, renderBusiness, useBusinessDefaults, useCatalogues } from './businessTestKit'

const TRADE = {
  status: 'berechnet',
  profitEur: 82_000,
  result: { additionsEur: 0, deductionsEur: 0, tradeIncomeBeforeLossEur: 82_000, lossUsedEur: 0, lossRemainingEur: 0, roundedTradeIncomeEur: 82_000, allowanceEur: 24_500, baseAmountEur: 2_012, multiplierPercent: 400, tradeTaxEur: 8_048 },
  multiplier: { percent: 400, source: 'korrektur', tableYear: null, note: null },
  bookFinancing: { debtChargesEur: 1_500, rentMovableEur: 0, rentImmovableEur: 12_000 },
  fromBook: ['debtChargesEur', 'rentImmovableEur'],
  priorYearLossRemainingEur: 7_300,
}

describe('values the book already holds', () => {
  it('the Gewerbesteuer names the items it took from the book', async () => {
    useBusinessDefaults()
    server.use(http.get(`${BASE_URL}/gewerbesteuer`, () => HttpResponse.json(TRADE)))
    renderBusiness('gewerbesteuer')
    const note = (await screen.findByTestId('gewst-aus-dem-buch')).textContent?.replace(/\s/g, ' ') ?? ''
    expect(note).toContain('Entgelte für Schulden 1.500,00 €')
    expect(note).toContain('Miete unbeweglicher Wirtschaftsgüter 12.000,00 €')
  })

  it('the Gewerbe inputs show the book’s amount beside an empty field and take the year before’s Fehlbetrag on request', async () => {
    useBusinessDefaults({ ...BASE_PROFILE, tradeTaxInputs: {} })
    server.use(http.get(`${BASE_URL}/gewerbesteuer`, () => HttpResponse.json(TRADE)))
    const puts: unknown[] = []
    server.use(http.put(BASE_URL, async ({ request }) => { puts.push(await request.json()); return HttpResponse.json(BASE_PROFILE) }))
    renderBusiness('gewerbedaten')
    expect((await screen.findByTestId('gewerbedaten-debtChargesEur-buch')).textContent?.replace(/\s/g, ' ')).toContain('1.500,00 €')
    expect((screen.getByTestId('gewerbedaten-debtChargesEur') as HTMLInputElement).placeholder).toBe('1500')
    expect(screen.queryByTestId('gewerbedaten-rentMovableEur-buch')).toBeNull()
    fireEvent.click(screen.getByTestId('gewerbedaten-vorjahr-uebernehmen'))
    expect((screen.getByTestId('gewerbedaten-lossCarriedForwardEur') as HTMLInputElement).value).toBe('7300')
    fireEvent.click(screen.getByTestId('gewerbedaten-speichern'))
    await waitFor(() => expect(puts[0]).toEqual({ tradeTaxInputs: { lossCarriedForwardEur: 7_300 } }))
  })

  it('the losses take the Vortrag the year before ended with, on request', async () => {
    useBusinessDefaults()
    const puts: unknown[] = []
    server.use(
      http.get(`${BASE_URL}/verluste`, () => HttpResponse.json({ facts: {}, rules: {}, businessProfitEur: 4_000, year: { newLossEur: 0, carryForwardDeductedEur: 0, remainingCarryForwardEur: 0 }, carryBack: null, priorYearCarriedForwardEur: 12_500 })),
      http.put(BASE_URL, async ({ request }) => { puts.push(await request.json()); return HttpResponse.json(BASE_PROFILE) }),
    )
    renderBusiness('verluste')
    fireEvent.click(await screen.findByTestId('verluste-vorjahr-uebernehmen'))
    await waitFor(() => expect(puts[0]).toEqual({ lossFacts: { carriedForwardEur: 12_500 } }))
  })

  it('the assets take the profit of the year before and the purchase’s input VAT from the book', async () => {
    useBusinessDefaults()
    useCatalogues()
    server.use(http.get(`${BASE_URL}/anlagen`, () => HttpResponse.json({
      register: { rows: [{ id: 'a1', label: 'Pkw', acquisitionCost: 4_000_000, closingBookValue: 3_500_000 }], totals: {} },
      records: [{ id: 'a1', vatCorrection: null, acquisitionInputVatCents: 760_000 }],
      priorYearProfitEur: 48_250.5,
    })))
    renderBusiness('anlagen')
    fireEvent.click(await screen.findByTestId('anlage-15a-a1'))
    expect((screen.getByTestId('anlage-15a-vorsteuer') as HTMLInputElement).value).toBe('7600,00')
    expect(screen.getByTestId('anlage-15a-vorsteuer-buch')).toBeTruthy()

    fireEvent.click(screen.getByTestId('anlage-neu'))
    fireEvent.click(screen.getByTestId('anlage-methode-linear'))
    fireEvent.change(screen.getByTestId('anlage-datum'), { target: { value: '15.02.2025' } })
    fireEvent.change(screen.getByTestId('anlage-sonder-afa'), { target: { value: '100' } })
    expect((screen.getByTestId('anlage-gewinn-vorjahr') as HTMLInputElement).value).toBe('48250,50')
    expect(screen.getByTestId('anlage-gewinn-vorjahr-buch').textContent).toContain('2024')
  })
})
