import { readMeta } from '../../src/common/draft-money.js'
import { asCents } from '@steuereule/core'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { createHash, randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { app, baseUrl, prisma, signUp, useAcceptanceServer } from '../support/acceptance-server.js'
import { confirmAnnexOverHttp } from '../support/confirm-annex-over-http.js'

const ALLOWED_ORIGIN = 'https://allowed.example.com'

const YEAR = 2025

describe('REQ-033 — MCP-Server mit fachlichen Werkzeugen (ADR-0052 §3 / §5 / §8 / §12 / #386)', () => {
  useAcceptanceServer({
    env: {
      GUEST_SESSION_SECRET: 'req-033-secret',
      BETTER_AUTH_SECRET: 'req-033-better-auth-secret-0123456789',
      BETTER_AUTH_URL: 'http://127.0.0.1:39982',
      CORS_ALLOWED_ORIGINS: ALLOWED_ORIGIN,
    },
    cleanup: async () => {
      for (const table of [
        'Kennzeichnung',
        'Lstb',
        'Kapital',
        'Rente',
        'Vermietungsobjekt',
        'Profile',
        'Stammdaten',
        'Freischaltung',
        'TaxDataAccessLog',
        'AuditEntry',
        'OauthAccessToken',
        'OauthClient',
      ]) {
        await prisma.$executeRawUnsafe(`DELETE FROM "${table}"`).catch(() => {})
      }
      await prisma.session.deleteMany().catch(() => {})
      await prisma.account.deleteMany().catch(() => {})
      await prisma.user.deleteMany().catch(() => {})
    },
  })

  // Contract comparison only. The live chat wording and provider latency are measured separately in the browser.
  it('T-46 compares the same confirmed facts from interview, MCP, chat drafts and mixed entry in two years', async () => {
    const { PDFDocument } = await import('pdf-lib')
    const { renderForms, FIELD_SETS } = await import('../../src/printout/form-renderer.js')
    const { minorAmount } = await import('@steuereule/core')
    const { runAsDatabaseUser } = await import('../../src/common/database-identity.js')
    const { InterviewService } = await import('../../src/interview/interview.service.js')
    const { LstbService } = await import('../../src/lstb/lstb.service.js')
    const { TaxEstimateService } = await import('../../src/tax-estimate/tax-estimate.service.js')
    const { PrintoutService } = await import('../../src/printout/printout.service.js')
    const { AdvisorDrafts } = await import('../../src/advisor/advisor-drafts.js')
    const { ADVISOR_REPOSITORY } = await import('../../src/advisor/advisor.repository.js')
    const repository = app.get<import('../../src/advisor/advisor.repository.js').AdvisorRepository>(ADVISOR_REPOSITORY)
    const paths = ['interview', 'mcp', 'chat', 'mixed'] as const
    // Only the MCP client confirms through an account session. The three service fixtures need isolated IDs.
    const account = await signUp('compare-mcp@example.com')
    const accounts = paths.map((path) => path === 'mcp' ? account : { userId: randomUUID(), cookie: '' })
    const { rawToken } = await createAssistantToken(account.userId)
    const client = new Client({ name: 'channel-comparison', version: '1' })
    await client.connect(new StreamableHTTPClientTransport(new URL(baseUrl + '/mcp'), {
      requestInit: { headers: { Authorization: 'Bearer ' + rawToken } },
    }))
    try {
      for (const year of [2024, 2025]) {
        const personal = { job: 'Angestellt', ausland: 'Nein', kinder: 'Nein', familienstand: 'Ledig', beruf: 'IT & Software' }
        const wage = { bruttoarbeitslohn: year === 2024 ? 62000.01 : 52000.50, lohnsteuer: year === 2024 ? 11800.37 : 11800.62, sozialversicherung: 11400 }
        const results = []
        for (const [i, path] of paths.entries()) {
          const { userId, cookie } = accounts[i]!
          const read = () => runAsDatabaseUser(userId, async () => {
            const estimate = await app.get(TaxEstimateService).getState(userId, year)
            const printout = await app.get(PrintoutService).check(userId, year)
            return { result: estimate.kind === 'spanne' ? estimate.result : null, missing: [...printout.missing].sort() }
          })
          if (path === 'interview' || path === 'mixed') {
            await runAsDatabaseUser(userId, async () => {
              for (const [questionId, value] of Object.entries(personal)) await app.get(InterviewService).postAnswer(userId, year, { questionId, value })
              if (path === 'interview') {
                for (const field of Object.keys(wage) as (keyof typeof wage)[]) await app.get(LstbService).setField(userId, year, field, { kind: 'erfasst', value: asCents(minorAmount(wage[field])) })
              }
            })
          }
          if (path === 'mcp') {
            for (const [screen, values] of [['interview', personal], ['lstb', wage]] as const) {
              const felder = Object.fromEntries(Object.entries(values).map(([field, value]) => [field, screen === 'lstb' ? { cent: minorAmount(value) } : String(value)]))
              const res = await client.callTool({ name: 'maske_eintragen_stapel', arguments: { taxYear: year, screen, felder } })
              expect(res.isError).not.toBe(true)
              expect(JSON.parse((res.content as { text: string }[])[0]!.text)).toMatchObject({ abgelehnt: 0 })
            }
            if (year === 2024) expect((await read()).missing).toContain('familienstand')
            const overview = await fetch(`${baseUrl}/v1/steuerjahre/${year}/bestaetigung`, { headers: { cookie } })
            const { annexes } = await overview.json() as { annexes: { annex: string; unconfirmed: number }[] }
            expect(annexes.some((annex) => annex.unconfirmed > 0)).toBe(true)
            for (const annex of annexes) expect((await confirmAnnexOverHttp(baseUrl, cookie, year, annex.annex)).status).toBe(200)
          }
          if (path === 'chat' || path === 'mixed') {
            const before = await read()
            await runAsDatabaseUser(userId, async () => {
              const actions = Object.entries({ ...(path === 'chat' ? personal : {}), ...wage }).map(([field, value]) => ({
                actionId: `${year}-${path}-${field}`, field, screen: field in wage ? 'lstb' as const : 'interview' as const,
                label: field, instance: null, status: 'pending' as const, newValue: String(value), previousValue: null, expectedPreviousValue: null,
                reason: 'Vergleich', sourceId: 'estg-9-1' as const, deltaEur: 0, beforeRefundEur: 0, afterRefundEur: 0,
              }))
              await repository.createMessage({ userId, taxYear: year, role: 'assistant', content: 'Vergleich', meta: readMeta({ actions }) })
              expect(await read()).toEqual(before)
              await app.get(AdvisorDrafts).applyBatch(userId, year, { drafts: actions.map(({ actionId }) => ({ actionId })) })
            })
          }
          await runAsDatabaseUser(userId, async () => {
            const saved = await app.get(LstbService).getState(userId, year)
            expect(saved.bruttoarbeitslohn.value, path).toBe(minorAmount(wage.bruttoarbeitslohn))
            const estimate = await app.get(TaxEstimateService).getState(userId, year)
            expect(estimate, path).toMatchObject({ breakdown: { persons: [{ grossWageEur: minorAmount(wage.bruttoarbeitslohn) }] } })
            const live = await app.get(PrintoutService).liveValues(userId, year)
            const employment = live.forms.find(form => form.formular === 'anlage-n')?.instances[0]
            expect(employment, path).toBeDefined()
            const bytes = await renderForms(FIELD_SETS[year]!, employment!.values, {
              templatesDirectory: new URL(`../../assets/vordrucke/${year}/`, import.meta.url), editable: true,
            })
            const form = (await PDFDocument.load(bytes)).getForm()
            expect(form.getTextField('anlN.kz110').getText(), path).toBe(year === 2024 ? '62000' : '52000')
            expect(form.getTextField('anlN.kz140').getText(), path).toBe(year === 2024 ? '11800,37' : '11800,62')
          })
          const after = await read()
          expect(after.result, path).not.toBeNull()
          if (i > 0) expect(after, path).toEqual(results[0])
          results.push(after)
        }
      }
    } finally {
      await client.close()
      const where = { userId: { in: accounts.map((entry) => entry.userId) } }
      await prisma.advisorChatMessage.deleteMany({ where })
      await prisma.interviewAnswer.deleteMany({ where })
      await prisma.taxYear.deleteMany({ where })
    }
  }, 90_000)

  async function createAssistantToken(
    userId: string,
    clientName = 'Claude Agent',
    scopes = ['openid', 'steuerdaten:read', 'steuerdaten:write', 'belege:write', 'zahllink:read'],
  ): Promise<{ rawToken: string; tokenHash: string; clientId: string }> {
    const rawToken = `test-bearer-${Math.random().toString(36).slice(2)}`
    const tokenHash = createHash('sha256').update(rawToken).digest('base64url')
    const clientId = `client-${Math.random().toString(36).slice(2)}`

    await prisma.oauthClient.create({
      data: {
        clientId,
        name: clientName,
        userId,
        scopes,
        redirectUris: ['http://localhost:8081/callback'],
      },
    })

    // The user consented to the assistant: every bearer request re-checks that the consent still exists (ADR-0052 §10).
    await prisma.oauthConsent.create({ data: { clientId, userId, scopes, resources: [], requestedUserInfoClaims: [] } })

    await prisma.oauthAccessToken.create({
      data: {
        token: tokenHash,
        clientId,
        userId,
        scopes,
        expiresAt: new Date(Date.now() + 3600_000),
      },
    })

    return { rawToken, tokenHash, clientId }
  }

  it('checks a return and reads a receipt over Streamable HTTP', async () => {
    const { userId } = await signUp('mcp-http@example.com')
    const { rawToken } = await createAssistantToken(userId)
    const client = new Client({ name: 'integration', version: '1' })
    await client.connect(new StreamableHTTPClientTransport(new URL(baseUrl + '/mcp'), {
      requestInit: { headers: { Authorization: 'Bearer ' + rawToken } },
    }))
    try {
      const call = async (name: string, args: Record<string, unknown> = {}) => {
        const res = await client.callTool({ name, arguments: { taxYear: YEAR, ...args } })
        const text = (res.content as Array<{ text: string }>)[0]!.text
        expect(res.isError, name + ' ' + text.slice(0, 200)).not.toBe(true)
        return JSON.parse(text)
      }
      const { tools } = await client.listTools()
      expect(tools.map((tool) => tool.name)).toEqual(expect.arrayContaining(['beleg_auslesen', 'betriebe_auflisten']))
      const initial = await call('pruefen')
      expect(initial.fragen).toContainEqual(expect.objectContaining({
        feld: 'religion', werTraegtEin: 'nur der Nutzer', hinweis: expect.stringContaining('kirchensteuerpflichtig'),
      }))
      const fields = {
        job: 'Angestellt', ausland: 'Nein', kinder: 'Nein', familienstand: 'Ledig', beruf: 'IT & Software',
        dhf: 'Nein', umzug: 'Nein', abfindung: 'Nein', lohnersatz: 'Nein', nebenjob: 'Nein',
        einkuenfte: 'Nein', spenden: 'Nein', 'kv-pv': 'Nein', riester: 'Nein',
        'vorauszahlungen-gate': 'Nein', 'haushalt-gate': 'Nein', 'gesundheit-gate': 'Nein',
      }
      expect(await call('maske_eintragen_stapel', { screen: 'interview', felder: fields })).toMatchObject({ abgelehnt: 0 })
      expect(await call('offene_fragen')).toMatchObject({ openQuestions: 0, next: null, bereiche: [] })
      expect((await call('steuerbericht')).interview.openQuestions).toBe(0)
      const scan = await call('beleg_auslesen', { rawText: 'Monitor 480 EUR am 10.05.2025' })
      expect(scan).toMatchObject({ screen: 'commute', felder: [{ feld: 'workEquipmentEur', wert: { cent: 48000 } }] })
      expect(await call('betriebe_auflisten')).toMatchObject({ betriebe: [] })
    } finally {
      await client.close()
    }
  })

  it('connects to /mcp/sse, handles JSON-RPC tools, writes unconfirmed data, and verifies user confirmation flow', async () => {
    const { cookie, userId } = await signUp('mcp-user@example.com')
    const { rawToken, tokenHash } = await createAssistantToken(userId, 'Claude Agent')

    // Seed master data to test masking
    await prisma.profile.create({
      data: {
        userId,
        firstName: 'Markus',
        lastName: 'Brenner',
        steuerId: '12345678901',
      },
    })
    await prisma.masterData.create({
      data: {
        userId,
        beruf: 'Entwickler',
        strasse: 'Grenzacherstrasse',
        hausnummer: '100',
        plz: '4058',
        wohnort: 'Basel',
        iban: 'DE89370400440532013000',
      },
    })

    // 1. Establish SSE connection with Bearer token
    const sseRes = await fetch(`${baseUrl}/mcp/sse`, {
      headers: {
        Authorization: `Bearer ${rawToken}`,
        Accept: 'text/event-stream',
      },
    })
    expect(sseRes.status).toBe(200)
    expect(sseRes.headers.get('content-type')).toContain('text/event-stream')

    const reader = sseRes.body!.getReader()
    const decoder = new TextDecoder()
    try {
      let initialChunk = ''
      while (!initialChunk.includes('event: endpoint')) {
        const { value } = await reader.read()
        initialChunk += decoder.decode(value, { stream: true })
      }

      // Extract endpoint relative URL containing sessionId
      const endpointLine = initialChunk.split('\n').find((line) => line.startsWith('data: '))
      expect(endpointLine).toBeDefined()
      const messagesEndpoint = endpointLine!.replace('data: ', '').trim()
      expect(messagesEndpoint).toContain('sessionId=')

      // 2. Call tools/list via POST /mcp/messages?sessionId=...
      const listToolsRpc = {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/list',
        params: {},
      }
      const listRes = await fetch(`${baseUrl}${messagesEndpoint}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${rawToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(listToolsRpc),
      })
      expect(listRes.status).toBe(202)

      // Read response from SSE stream
      let messageChunk = ''
      while (!messageChunk.includes('"result":')) {
        const { value } = await reader.read()
        messageChunk += decoder.decode(value, { stream: true })
      }
      expect(messageChunk).toContain('haushalt_ueberblick')
      expect(messageChunk).toContain('maske_eintragen')
      expect(messageChunk).toContain('ausdruck_vorpruefung')

      // 3. Call haushalt_ueberblick via JSON-RPC
      const standRpc = {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: {
          name: 'haushalt_ueberblick',
          arguments: { taxYear: YEAR },
        },
      }
      await fetch(`${baseUrl}${messagesEndpoint}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${rawToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(standRpc),
      })

      let standChunk = ''
      while (!standChunk.includes('"id":2') && !standChunk.includes('"id": 2')) {
        const { value } = await reader.read()
        standChunk += decoder.decode(value, { stream: true })
      }
      // The read view (ADR-0052 amendment 3): no names, identifiers or street, not even masked.
      expect(standChunk).toContain('"result"')
      for (const personal of ['Markus', 'Brenner', '12345678901', '12*******01', 'Grenzacherstrasse', 'M***']) {
        expect(standChunk).not.toContain(personal)
      }

      // 4. Call maske_eintragen via JSON-RPC (writing unconfirmed value)
      const writeRpc = {
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: {
          name: 'maske_eintragen',
          arguments: {
            taxYear: YEAR,
            screen: 'lstb',
            field: 'bruttoarbeitslohn',
            value: { cent: 7500000 },
          },
        },
      }
      await fetch(`${baseUrl}${messagesEndpoint}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${rawToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(writeRpc),
      })

      let writeChunk = ''
      while (!writeChunk.includes('"id":3') && !writeChunk.includes('"id": 3')) {
        const { value } = await reader.read()
        writeChunk += decoder.decode(value, { stream: true })
      }
      expect(writeChunk).toContain('geschrieben')

      // 5. Verify unconfirmed value via user's REST endpoint
      const overviewRes = await fetch(`${baseUrl}/v1/steuerjahre/${YEAR}/bestaetigung`, {
        headers: { cookie },
      })
      expect(overviewRes.status).toBe(200)
      const overviewBody = (await overviewRes.json()) as {
        annexes: Array<{
          annex: string
          unconfirmed: number
          values: Array<{ value: string; provenance: { kind: string; name: string } }>
        }>
      }
      expect(overviewBody.annexes).toHaveLength(1)
      const anlageN = overviewBody.annexes[0]!
      expect(anlageN.annex).toBe('anlageN')
      expect(anlageN.unconfirmed).toBe(1)
      expect(anlageN.values[0]!.value).toBe('75000')
      expect(anlageN.values[0]!.provenance).toEqual({
        kind: 'assistent',
        name: 'Claude Agent',
      })

      // 6. User confirms Anlage N in the app
      const confirmRes = await confirmAnnexOverHttp(baseUrl, cookie, YEAR, 'anlageN')
      expect(confirmRes.status).toBe(200)
      const confirmedBody = (await confirmRes.json()) as { annexes: unknown[] }
      expect(confirmedBody.annexes).toEqual([])

      // 7. Revoke OAuth token
      await prisma.oauthAccessToken.update({
        where: { token: tokenHash },
        data: { revoked: new Date() },
      })

      // Revoked token receives 401 Unauthorized
      const revokedSseRes = await fetch(`${baseUrl}/mcp/sse`, {
        headers: {
          Authorization: `Bearer ${rawToken}`,
          Accept: 'text/event-stream',
        },
      })
      expect(revokedSseRes.status).toBe(401)

      // 8. Forbidden actions remain forbidden for assistant tokens (ADR-0052 §4)
      const { rawToken: freshToken } = await createAssistantToken(userId, 'Active Assistant')
      const deleteAccountRes = await fetch(`${baseUrl}/v1/account`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${freshToken}`,
        },
      })
      expect(deleteAccountRes.status).toBe(403)
    } finally {
      // An open event stream keeps the server from closing; release it whether the steps passed or not.
      await reader.cancel()
    }
  })
})
