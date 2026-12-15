import { it, expect, vi } from 'vitest'
import { registerComfortTools } from '../src/mcp/tools/comfort-tools.js'
import { connectMcpTools } from './support/mcp-client.js'

it.each([true, false])('does not warn of late filing for a filed year, assessed %s', async assessed => {
  const filingState = vi.fn(async () => ({ filed: true, assessed }))
  const getDeadlines = vi.fn(async () => { throw new Error('Already filed') })
  const { call } = await connectMcpTools(registerComfortTools, { deps: {
    deadlines: { getDeadlines },
    historyAnalysis: { filingState, read: async () => ({ years: [] }) },
  } })
  const { body } = await call('fristen', { taxYear: 2025 })
  expect(filingState).toHaveBeenCalledWith('user-test', 2025)
  expect(getDeadlines).not.toHaveBeenCalled()
  expect(body.stand).toBe(assessed ? 'bescheid' : 'eingereicht')
  if (assessed) expect(body.naechsterSchritt).toBe('bescheid_abgleichen')
  for (const key of ['abgabefrist', 'verbleibendeTage', 'verspaetungszuschlag']) expect(body).not.toHaveProperty(key)
})
