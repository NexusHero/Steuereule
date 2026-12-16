// ADR-0101 §22: the company car page computes first and books only on „Buchen“.
import { describe, it, expect } from 'vitest'
import { screen, fireEvent, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { server } from '../../../test/test-msw-server'
import { BASE_URL, YEAR, renderBusiness, useBusinessDefaults } from './businessTestKit'

describe('the company car', () => {
  it('computes the private use of an electric car and books it on request', async () => {
    useBusinessDefaults()
    const sent: unknown[] = []
    let booked = 0
    server.use(
      http.post(`${BASE_URL}/firmenwagen`, async ({ request }) => {
        sent.push(await request.json())
        return HttpResponse.json({ kind: 'berechnet', method: 'pauschal', factor: 0.25, assessedListPriceEur: 13_000, privateUseEur: 1_560, commute: null, capped: false, vat: { baseEur: 4_992, vatEur: 948.48, freeOfVatEur: 1_248 } })
      }),
      http.post(`${BASE_URL}/firmenwagen/buchen`, () => {
        booked++
        return HttpResponse.json([])
      }),
    )
    renderBusiness('firmenwagen')
    fireEvent.click(await screen.findByTestId('kfz-antrieb-elektro'))
    fireEvent.change(screen.getByTestId('kfz-listPriceGrossEur'), { target: { value: '52000' } })
    fireEvent.change(screen.getByTestId('kfz-acquired'), { target: { value: '2024-05-01' } })
    fireEvent.click(screen.getByTestId('kfz-berechnen'))
    expect((await screen.findByTestId('kfz-privatanteil')).textContent?.replace(/\s/g, ' ')).toContain('1.560,00 €')
    expect(screen.getByText(/nur zu 0,25/)).toBeTruthy()
    expect(sent[0]).toMatchObject({ drive: 'elektro', listPriceGrossEur: 52_000, acquired: '2024-05-01', method: 'pauschal', monthsInBusiness: 12, businessShareOver50: true })
    expect(booked).toBe(0)
    fireEvent.click(screen.getByTestId('kfz-buchen'))
    await waitFor(() => expect(booked).toBe(1))
    expect(await screen.findByTestId('kfz-gebucht')).toBeTruthy()
    expect(screen.queryByTestId('kfz-buchen')).toBeNull()
  })

  it('asks the battery of an electric car bought before 2023, the AfA for the cap, and by logbook the leasing', async () => {
    useBusinessDefaults()
    const sent: unknown[] = []
    server.use(
      http.post(`${BASE_URL}/firmenwagen`, async ({ request }) => {
        sent.push(await request.json())
        return HttpResponse.json({ kind: 'berechnet', method: 'pauschal', factor: 1, assessedListPriceEur: 27_800, privateUseEur: 3_336, commute: null, capped: false, vat: null })
      }),
    )
    renderBusiness('firmenwagen')
    fireEvent.click(await screen.findByTestId('kfz-antrieb-elektro'))
    fireEvent.change(screen.getByTestId('kfz-listPriceGrossEur'), { target: { value: '36250' } })
    fireEvent.change(screen.getByTestId('kfz-acquired'), { target: { value: '2016-02-01' } })
    fireEvent.change(screen.getByTestId('kfz-batteryKwh'), { target: { value: '24' } })
    fireEvent.change(screen.getByTestId('kfz-depreciationEur'), { target: { value: '4000' } })
    fireEvent.click(screen.getByTestId('kfz-berechnen'))
    await waitFor(() => expect(sent[0]).toMatchObject({ batteryKwh: 24, depreciationEur: 4_000 }))
    // Bought from 2023 there is no battery deduction to ask for.
    fireEvent.change(screen.getByTestId('kfz-acquired'), { target: { value: '2024-02-01' } })
    expect(screen.queryByTestId('kfz-batteryKwh')).toBeNull()
    fireEvent.click(screen.getByTestId('kfz-methode-fahrtenbuch'))
    fireEvent.change(screen.getByTestId('kfz-leasingEur'), { target: { value: '3000' } })
    fireEvent.click(screen.getByTestId('kfz-berechnen'))
    await waitFor(() => expect(sent[1]).toMatchObject({ method: 'fahrtenbuch', leasingEur: 3_000 }))
    expect(sent[1]).not.toHaveProperty('batteryKwh')
  })

  it('counts the months in business from a car bought during the year, and keeps a count typed by hand', async () => {
    useBusinessDefaults()
    const sent: unknown[] = []
    server.use(
      http.post(`${BASE_URL}/firmenwagen`, async ({ request }) => {
        sent.push(await request.json())
        return HttpResponse.json({ kind: 'offen', missing: ['gesamtkosten'] })
      }),
    )
    renderBusiness('firmenwagen')
    fireEvent.change(await screen.findByTestId('kfz-listPriceGrossEur'), { target: { value: '40000' } })
    // Bought on 15 April of the tax year: April counts, so nine months (R 8.1 Abs. 9 Nr. 1 LStR).
    fireEvent.change(screen.getByTestId('kfz-acquired'), { target: { value: `${YEAR}-04-15` } })
    expect((screen.getByTestId('kfz-monthsInBusiness') as HTMLInputElement).value).toBe('9')
    fireEvent.change(screen.getByTestId('kfz-acquired'), { target: { value: `${YEAR - 3}-04-15` } })
    expect((screen.getByTestId('kfz-monthsInBusiness') as HTMLInputElement).value).toBe('12')
    // Sold in the autumn: the user's count stays when the date is corrected afterwards.
    fireEvent.change(screen.getByTestId('kfz-monthsInBusiness'), { target: { value: '10' } })
    fireEvent.change(screen.getByTestId('kfz-acquired'), { target: { value: `${YEAR - 3}-04-16` } })
    fireEvent.click(screen.getByTestId('kfz-berechnen'))
    await waitFor(() => expect(sent[0]).toMatchObject({ monthsInBusiness: 10 }))
  })

  it('works the logbook’s private share out from the private and the total km', async () => {
    useBusinessDefaults()
    const sent: unknown[] = []
    server.use(
      http.post(`${BASE_URL}/firmenwagen`, async ({ request }) => {
        sent.push(await request.json())
        return HttpResponse.json({ kind: 'offen', missing: ['gesamtkosten'] })
      }),
    )
    renderBusiness('firmenwagen')
    fireEvent.change(await screen.findByTestId('kfz-listPriceGrossEur'), { target: { value: '40000' } })
    fireEvent.change(screen.getByTestId('kfz-acquired'), { target: { value: '2022-01-01' } })
    fireEvent.click(screen.getByTestId('kfz-methode-fahrtenbuch'))
    fireEvent.change(screen.getByTestId('kfz-totalKm'), { target: { value: '20000' } })
    fireEvent.change(screen.getByTestId('kfz-privateKm'), { target: { value: '4680' } })
    expect(screen.getByTestId('kfz-privatanteil-berechnet').textContent).toContain('23,4 %')
    const percent = screen.getByTestId('kfz-privatePercent')
    expect(percent.getAttribute('placeholder')).toBe('23,4')
    fireEvent.change(percent, { target: { value: '12' } })
    expect(screen.queryByTestId('kfz-privatanteil-berechnet')).toBeNull()
    fireEvent.click(screen.getByTestId('kfz-berechnen'))
    expect(await screen.findByText(/Entweder private Kilometer/)).toBeTruthy()
    expect(sent).toHaveLength(0)
    fireEvent.change(percent, { target: { value: '' } })
    expect(percent.getAttribute('placeholder')).toBe('23,4')
    fireEvent.click(screen.getByTestId('kfz-berechnen'))
    await waitFor(() => expect(sent[0]).toMatchObject({ totalKm: 20_000, privateKm: 4680 }))
    expect(sent[0]).not.toHaveProperty('privateShare')
  })

  it('asks for the list price and the date before it computes', async () => {
    useBusinessDefaults()
    renderBusiness('firmenwagen')
    fireEvent.click(await screen.findByTestId('kfz-berechnen'))
    expect(await screen.findByText(/Listenpreis und Anschaffungsdatum/)).toBeTruthy()
    expect(screen.getByTestId('kfz-listPriceGrossEur').getAttribute('placeholder')).toBe('–')
  })

  it('retains cents from the register and manual input and requires another preview after editing', async () => {
    useBusinessDefaults()
    const sent: unknown[] = []
    server.use(
      http.get(`${BASE_URL}/firmenwagen/buchwerte`, () => HttpResponse.json({ kind: 'buch', totalCostsEur: 2468.01, depreciationEur: 0, leasingEur: 0, costsWithInputVatEur: 0, acquired: '2025-05-01' })),
      http.post(`${BASE_URL}/firmenwagen`, async ({ request }) => {
        sent.push(await request.json())
        return HttpResponse.json({ kind: 'berechnet', privateUseEur: 1234.01 })
      }),
    )
    renderBusiness('firmenwagen')
    await waitFor(() => expect((screen.getByTestId('kfz-totalCostsEur') as HTMLInputElement).value).toBe('2468,01'))
    fireEvent.click(screen.getByTestId('kfz-methode-fahrtenbuch'))
    const change = (key: string, value: string) => fireEvent.change(screen.getByTestId('kfz-' + key), { target: { value } })
    change('listPriceGrossEur', '45.000,01')
    change('privatePercent', '50')
    fireEvent.click(screen.getByTestId('kfz-berechnen'))
    expect((await screen.findByTestId('kfz-privatanteil')).textContent?.replace(/\s/g, ' ')).toContain('1.234,01 €')
    expect(sent[0]).toMatchObject({ listPriceGrossEur: 45000.01, totalCostsEur: 2468.01, privateShare: 0.5 })
    expect(screen.getByTestId('kfz-buchen')).toBeTruthy()
    change('totalCostsEur', '2468,02')
    expect(screen.queryByTestId('kfz-privatanteil')).toBeNull()
    expect(screen.queryByTestId('kfz-buchen')).toBeNull()
    change('monthsInBusiness', '3,5')
    fireEvent.click(screen.getByTestId('kfz-berechnen'))
    expect(await screen.findByText(/1 bis 12 Monate/)).toBeTruthy()
    expect(sent).toHaveLength(1)
  })

  it('says the 1 % rule needs more than half business use', async () => {
    useBusinessDefaults()
    server.use(http.post(`${BASE_URL}/firmenwagen`, () => HttpResponse.json({ kind: 'nicht_zulaessig', reason: 'betriebliche_nutzung_bis_50' })))
    renderBusiness('firmenwagen')
    fireEvent.change(await screen.findByTestId('kfz-listPriceGrossEur'), { target: { value: '40000' } })
    fireEvent.change(screen.getByTestId('kfz-acquired'), { target: { value: '2022-01-01' } })
    fireEvent.click(screen.getByTestId('kfz-ueber50-nein'))
    fireEvent.click(screen.getByTestId('kfz-berechnen'))
    expect(await screen.findByTestId('kfz-nicht-zulaessig')).toBeTruthy()
  })

  it('fills the Fahrtenbuch fields from the Kfz accounts and the asset register, and keeps what the user typed', async () => {
    useBusinessDefaults()
    const sent: unknown[] = []
    server.use(
      http.get(`${BASE_URL}/firmenwagen/buchwerte`, () => HttpResponse.json({ kind: 'buch', totalCostsEur: 8_400, depreciationEur: 6_000, leasingEur: 500, costsWithInputVatEur: 1_500, acquired: '2025-05-01' })),
      http.post(`${BASE_URL}/firmenwagen`, async ({ request }) => {
        sent.push(await request.json())
        return HttpResponse.json({ kind: 'offen', method: 'fahrtenbuch' })
      }),
    )
    renderBusiness('firmenwagen')
    fireEvent.click(await screen.findByTestId('kfz-methode-fahrtenbuch'))
    await waitFor(() => expect((screen.getByTestId('kfz-totalCostsEur') as HTMLInputElement).value).toBe('8400'))
    expect((screen.getByTestId('kfz-depreciationEur') as HTMLInputElement).value).toBe('6000')
    expect((screen.getByTestId('kfz-acquired') as HTMLInputElement).value).toBe('2025-05-01')
    const months = screen.getByTestId('kfz-monthsInBusiness') as HTMLInputElement
    expect(months.value).toBe('8')
    expect(screen.getByTestId('kfz-aus-dem-buch').textContent).toContain('Buch')
    fireEvent.change(screen.getByTestId('kfz-leasingEur'), { target: { value: '450' } })
    fireEvent.change(screen.getByTestId('kfz-listPriceGrossEur'), { target: { value: '40000' } })
    fireEvent.click(screen.getByTestId('kfz-berechnen'))
    await waitFor(() => expect(sent[0]).toMatchObject({ totalCostsEur: 8_400, depreciationEur: 6_000, leasingEur: 450, costsWithInputVatEur: 1_500, acquired: '2025-05-01', monthsInBusiness: 8 }))
    fireEvent.change(months, { target: { value: '' } })
    fireEvent.click(screen.getByTestId('kfz-berechnen'))
    expect(await screen.findByText(/1 bis 12 Monate/)).toBeTruthy()
    expect(sent).toHaveLength(1)
  })

  it('says the costs need splitting when the register holds two cars', async () => {
    useBusinessDefaults()
    server.use(http.get(`${BASE_URL}/firmenwagen/buchwerte`, () => HttpResponse.json({ kind: 'mehrereFahrzeuge', totalCostsEur: null, depreciationEur: null, leasingEur: null, costsWithInputVatEur: null, acquired: null })))
    renderBusiness('firmenwagen')
    expect((await screen.findByTestId('kfz-mehrere-fahrzeuge')).textContent).toContain('mehrere')
    expect((screen.getByTestId('kfz-totalCostsEur') as HTMLInputElement).value).toBe('')
  })
})
