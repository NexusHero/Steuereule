import { describe, expect, it } from 'vitest'
import { buildCaseBlock } from '../src/ki/advisor-prompt.js'
import { registerStatusTools } from '../src/mcp/tools/status-tools.js'
import { buildAdvisorTestKit } from './fakes/advisor-test-kit.js'
import { connectMcpTools } from './support/mcp-client.js'

async function withHints() {
  const kit = buildAdvisorTestKit()
  await kit.owlModeService.setSetting('user-test', true)
  kit.interviewRepo.seed('user-test', 2025, { 'spenden-betrag': '321' })
  kit.interviewRepo.seed('user-test', 2026, { homeoffice: 'Fast immer', tage: '210' })
  return kit
}

describe('one unit for every owl hint and its alternatives', () => {
  it('states cents explicitly in the actual model input', async () => {
    const kit = await withHints()
    const digest = await kit.service.buildCaseDigest('user-test', 2026)
    const prompt = buildCaseBlock({ digest })
    expect(digest.openOwlHints.map(h => h.amountCent)).toEqual([126000, 9600])
    expect(prompt).toContain('"amountCent":126000')
    expect(prompt).toContain('"amountCent":9600')
    expect(prompt).not.toContain('"amountEur":9600')
  })

  it('keeps cents in MCP with the correct name for cards and both paths', async () => {
    const kit = await withHints()
    const { call } = await connectMcpTools(registerStatusTools, { deps: { owlMode: kit.owlModeService } })
    const answer = await call('eulen_hinweise', { taxYear: 2026 })
    expect(answer.body).toMatchObject({
      cards: [
        { amountCent: 126000, paths: [{ amountCent: 126000 }, { amountCent: 126000 }] },
        { amountCent: 9600 },
      ],
    })
    expect(answer.text).not.toContain('amountEur')
  })
})
