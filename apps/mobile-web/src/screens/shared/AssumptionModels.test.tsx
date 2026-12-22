import { expect, it } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { asCents } from '@steuereule/core'
import { server } from '../../../test/test-msw-server'
import { renderWithQuery } from '../../../test/test-render'
import { AssumptionModels } from './AssumptionModels'

it('opens on demand, retries and compares both ends of a band against a local reference', async () => {
  const calls:string[] = []
  server.use(http.get('*/v1/steuerjahre/2025/vorschau/annahmen',({request}) => {
    calls.push(request.url)
    if (calls.length===1) return new HttpResponse(null,{status:503})
    return HttpResponse.json({year:2025,steps:[
      {person:'B',rule:'credit',rate:1.04,rateSource:'Beleg',before:{from:90,to:110},after:{from:120.01,to:140},originalEur:35,alternativeEur:65},
      {person:'A',rule:'payment',missing:'paid'},
    ]})
  }))
  renderWithQuery(<AssumptionModels year={2025} target={asCents(15072)} />)
  expect(calls).toHaveLength(0)
  fireEvent.click(screen.getByText('Annahmen im Steuerfall vergleichen'))
  fireEvent.click(await screen.findByText('Rechnung erneut laden'))
  expect((await screen.findByText(/Zum Vergleichswert/)).textContent).toMatch(/10,72.*30,71/)
  expect(screen.getByText(/Saldo bisher/).textContent).toMatch(/90,00.*110,00.*120,01.*140,00.*30,00.*30,01/)
  expect(screen.getByText(/EUR\/CHF/).textContent).toContain('1,04')
  expect(screen.getByText(/Welche Vorauszahlungen/)).toBeTruthy()
  expect(calls).toHaveLength(2)
  expect(calls.join()).not.toContain('15072')
  expect(screen.queryByText('Vergleich schließen')).toBeNull()
  fireEvent.click(screen.getByText('Annahmen ausblenden'))
  expect(screen.queryByText(/Zum Vergleichswert/)).toBeNull()
})
