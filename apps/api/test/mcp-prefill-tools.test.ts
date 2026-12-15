// ADR-0121 rule 15: an assistant reads the reports retrieved from the tax office, never the sender's name, and can
// start nothing; on a server without the Belegabruf the tool says so.
import { prefillPlan, type TaxOfficeReport } from '@steuereule/core'
import { describe, expect, it, vi } from 'vitest'
import { registerPrefillTools } from '../src/mcp/tools/prefill-tools.js'
import { connectMcpTools } from './support/mcp-client.js'

const report: TaxOfficeReport = {
  id: 'm1',
  kind: 'lohnsteuerbescheinigung',
  taxYear: 2025,
  sender: 'Geheime Arbeitgeber GmbH',
  reportedOn: '2026-02-20',
  version: 1,
  amounts: { bruttoarbeitslohn: 48000 },
}

describe('meldungen_vom_finanzamt', () => {
  it('lists the reports with the fields they fill and the deviations, without the sender', async () => {
    const yearReports = vi.fn().mockResolvedValue({
      reports: [report],
      plan: prefillPlan([report], 2025),
      deviations: [{ key: 'lstb.bruttoarbeitslohn', reported: '48000', entered: '47500', reportId: 'm1' }],
    })
    const { call } = await connectMcpTools(registerPrefillTools, { deps: { prefill: { available: true, yearReports } } })
    const answer = await call('meldungen_vom_finanzamt', { taxYear: 2025 })
    expect(answer.isError).toBe(false)
    expect(answer.body).toEqual({
      steuerjahr: 2025,
      meldungen: [{ id: 'm1', art: 'lohnsteuerbescheinigung', gemeldetAm: '2026-02-20', version: 1, felder: [{ key: 'lstb.bruttoarbeitslohn', wert: { cent: 4800000 } }], nichtUebernommen: null }],
      abweichungen: [{ key: 'lstb.bruttoarbeitslohn', gemeldet: '48000', eingetragen: '47500' }],
    })
    expect(answer.text).not.toContain('Geheime')
    expect(yearReports).toHaveBeenCalledWith('user-test', 2025)
  })

  it('says the Belegabruf is not set up instead of reading', async () => {
    const yearReports = vi.fn()
    const { call } = await connectMcpTools(registerPrefillTools, { deps: { prefill: { available: false, yearReports } } })
    const answer = await call('meldungen_vom_finanzamt', { taxYear: 2025 })
    expect(answer.isError).toBe(true)
    expect(answer.text).toContain('NOT_AVAILABLE')
    expect(yearReports).not.toHaveBeenCalled()
  })
})
