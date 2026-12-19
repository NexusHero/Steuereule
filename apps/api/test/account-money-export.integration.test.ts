import type { Prisma } from '@prisma/client'
import { describe, expect, it, vi } from 'vitest'
import type { ExportDocument } from '../src/account/export/export-document.js'
import { buildExportReportHtml } from '../src/account/export/export-report-template.js'
import { PlaywrightPdfRenderer } from '../src/account/export/pdf-renderer.playwright.js'
import { toExportEntry } from '../src/account/tax-data-export.repository.prisma.js'
import { PERSONAL_DATA_REGISTRY } from '../src/personal-data/personal-data-registry.js'
import { SCHEMA_MODEL } from '../src/prisma/schema-model.js'
import { encodeStored, storageUnit } from '../src/prisma/tax-money.js'
import { baseUrl, prisma, signUp, useAcceptanceServer } from './support/acceptance-server.js'

async function pdfText(bytes: Uint8Array) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const task = getDocument({ data: new Uint8Array(bytes), useSystemFonts: true })
  try {
    const pdf = await task.promise
    const text: string[] = []
    for (let index = 1; index <= pdf.numPages; index++) {
      const content = await (await pdf.getPage(index)).getTextContent()
      for (const item of content.items) if ('str' in item) text.push(item.str)
    }
    return text.join(' ')
  } finally {
    await task.destroy()
  }
}

const timestamp = '2025-01-02T03:04:05.000Z'
const privateFormat = /(?:ct1|rp1|ad1|pf1|pay1):|betragCent/

function registryDocument(): ExportDocument {
  const registry = new Set(PERSONAL_DATA_REGISTRY.map(entry => entry.model))
  const taxData = []
  for (const model of SCHEMA_MODEL.datamodel.models) {
    const row: Record<string, unknown> = { questionId: 'spenden-betrag', itemKey: 'chLohnausweis.krankenkasseChf' }
    const expected: Record<string, string> = {}
    for (const field of model.fields) {
      if (!field.documentation?.includes('@money=')) continue
      expect(registry.has(model.name), model.name).toBe(true)
      const unit = storageUnit(model.name, field.name, row)
      expect(unit, model.name + '.' + field.name).toBeDefined()
      let value = unit === 'rappen' ? '1234.01' : '52000.5'
      if (unit === 'certificates') {
        const bank = { name: 'West', inhaber: 'A', kapitalertraege: 120000, sparerPauschbetrag: 0,
          kapitalertragsteuer: 5533, kirchensteuer: 0, solidaritaetszuschlag: 267 }
        row[field.name] = encodeStored(unit, JSON.stringify({ unit: 'cent', rows: [bank] }))
        expected[field.dbName ?? field.name] = JSON.stringify({ unit: 'EUR', rows: [{ ...bank, kapitalertraege: '1200',
          sparerPauschbetrag: '0', kapitalertragsteuer: '55.33', kirchensteuer: '0', solidaritaetszuschlag: '2.67' }] })
        continue
      }
      if (unit === 'repairs') value = '[{"betrag":10,"datum":"2024-01-02"}]'
      if (unit === 'business') value = '{"financing":{"debtChargesEur":101.13},"roomEur":[12.01,0]}'
      if (unit === 'asset') value = '{"byYear":{"2025":1},"costReduction":7,"priorYearProfitEur":1234.01}'
      if (unit === 'payroll') value = JSON.stringify({
        kind: 'regulaer', church: null, grossEur: 2222.33, wageTaxEur: 222.32, soliEur: 0,
        churchTaxEur: 0, employeeSocialEur: 0, employerSocialEur: 0, netEur: 2000.01,
      })
      if (unit === 'prefill') value = '{"kind":"lohnsteuerbescheinigung","amounts":{"lohnsteuer":9810.01}}'
      if (unit === 'advisor') value = '{"actions":[{"screen":"lstb","field":"lohnsteuer","newValue":"9810.01"}]}'
      row[field.name] = encodeStored(unit, value)
      expected[field.dbName ?? field.name] = value
    }
    if (!Object.keys(expected).length) continue
    const entry = toExportEntry(model.name, model.name as Prisma.ModelName, row)
    expect(entry.fields, model.name).toMatchObject(expected)
    taxData.push(entry)
  }
  expect(taxData.length).toBeGreaterThan(0)
  return {
    schemaVersion: '1.0', exportedAt: timestamp, profile: null,
    account: { name: 'Test', email: 'account@example.test', emailVerified: true, authProviders: [], createdAt: timestamp },
    taxData, receiptFiles: [], accountData: [], accessLog: [],
  }
}

describe('account export with minor-v1 storage', () => {
  useAcceptanceServer({
    cleanup: async () => {
      await prisma.legalHold.deleteMany()
      await prisma.filingVersion.deleteMany()
      await prisma.assessment.deleteMany()
      await prisma.interviewAnswer.deleteMany()
      await prisma.lstb.deleteMany()
      await prisma.chSalaryCertificate.deleteMany()
      await prisma.taxYear.deleteMany()
      await prisma.taxDataAccessLog.deleteMany()
      await prisma.session.deleteMany()
      await prisma.account.deleteMany()
      await prisma.user.deleteMany()
    },
    env: {
      TAX_MONEY_STORAGE: 'minor-v1', GUEST_SESSION_SECRET: 'money-export-test-secret',
      BETTER_AUTH_SECRET: 'money-export-test-secret-0123456789abcdefgh',
      BETTER_AUTH_URL: 'http://127.0.0.1:39992', CORS_ALLOWED_ORIGINS: 'https://allowed.example.com',
    },
  })

  it.each([undefined, 'minor-v1'])('keeps filing cents on the assessment and exports identical euro values (storage %s)', async (mode) => {
    const { cookie } = await signUp('minor-filing-' + (mode ?? 'legacy') + '@example.com')
    const year = baseUrl + '/v1/steuerjahre/2025/'
    const legacy = { cookie, 'content-type': 'application/json' }
    const tagged = { ...legacy, 'x-tax-money': 'minor-v1' }
    const write = async (path: string, method: 'PUT' | 'POST', body: unknown) => {
      const response = await fetch(year + path, { method, headers: tagged, body: JSON.stringify(body) })
      expect(response.status, path).toBe(200)
    }
    try {
      vi.stubEnv('TAX_MONEY_STORAGE', mode)
      await write('interview/antworten', 'POST', { questionId: 'job', value: 'Angestellt' })
      for (const [field, cent] of [['bruttoarbeitslohn', 5200001], ['lohnsteuer', 981050], ['sozialversicherung', 988000]]) {
        await write('lstb/' + field, 'PUT', { kind: 'erfasst', value: { cent } })
      }
      await write('abgabe', 'POST', { submittedOn: '2026-03-14' })
      await write('bescheid/feld/bruttoarbeitslohnA', 'PUT', { kind: 'erfasst', value: { cent: 5200000 } })
      await write('bescheid/feld/anrechnung', 'PUT', { kind: 'erfasst', value: { cent: 981050 } })
      const setCredit = (value: number) => fetch(year + 'bescheid/feld/anrechnung', {
        method: 'PUT', headers: legacy, body: JSON.stringify({ kind: 'erfasst', value }),
      })
      for (const [headers, expected] of [[legacy, 9810.50], [tagged, { cent: 981050 }]] as const) {
        const response = await fetch(year + 'bescheid', { headers })
        expect(response.status).toBe(200)
        const { diff } = await response.json() as { diff: { groups: { rows: unknown[] }[]; ownDeviations: unknown[] } }
        const rows = diff.groups.flatMap((group) => group.rows)
        expect(rows).toContainEqual(expect.objectContaining({ position: 'anrechnung', status: 'same', declared: expected, assessed: expected }))
        expect(rows).toContainEqual(expect.objectContaining({ position: 'bruttoarbeitslohnA', status: 'same' }))
        expect(diff.ownDeviations).toHaveLength(0)
      }
      const changed = await setCredit(9810.49)
      expect(changed.status).toBe(200)
      expect(await changed.json()).toMatchObject({
        diff: { ownDeviations: [expect.objectContaining({ position: 'anrechnung', difference: -0.01, status: 'deviation' })] },
      })
      expect((await setCredit(9810.50)).status).toBe(200)
      const response = await fetch(baseUrl + '/v1/account/export?format=json', { headers: { cookie } })
      expect(response.status).toBe(200)
      const document = await response.json() as ExportDocument
      const snapshot = document.taxData.find((row) => row.area === 'Eingereichte Fassung')!.fields.positionen
      const exported = JSON.parse(String(snapshot))
      expect(exported).toMatchObject({ positions: { bruttoarbeitslohnA: 52000.01, anrechnung: 9810.5 } })
      expect(exported).not.toHaveProperty('unit')
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('exports every annotated column with readable amounts in JSON and rendered PDF', async () => {
    const document = registryDocument()
    expect(JSON.stringify(document)).not.toMatch(privateFormat)
    const renderer = new PlaywrightPdfRenderer()
    try {
      const text = await pdfText(await renderer.renderPdf(buildExportReportHtml(document)))
      expect(text).toContain('1234.01')
      expect(text).toContain('52000.5')
      expect(text).toContain('2222.33')
      expect(text).not.toContain('222233')
      expect(text).not.toMatch(privateFormat)
    } finally {
      await renderer.onModuleDestroy()
    }
  })

  it('never sends storage prefixes in either download after real German and Swiss writes', async () => {
    const { cookie } = await signUp('minor-export@example.com')
    const headers = { cookie, 'content-type': 'application/json', 'x-tax-money': 'minor-v1' }
    for (const [path, value] of [['lstb/bruttoarbeitslohn', { cent: 5200050 }], ['lstb/lohnsteuer', { cent: 981001 }], ['ch-lohnausweis/bruttolohn-total', { rappen: 123401 }]] as const) {
      const response = await fetch(baseUrl + '/v1/steuerjahre/2025/' + path, { method: 'PUT', headers, body: JSON.stringify({ kind: 'erfasst', value }) })
      expect(response.status).toBe(200)
    }
    for (const format of ['json', 'pdf']) {
      const response = await fetch(baseUrl + '/v1/account/export?format=' + format, { headers: { cookie } })
      expect(response.status).toBe(200)
      const text = format === 'json' ? await response.text() : await pdfText(new Uint8Array(await response.arrayBuffer()))
      expect(text, format).not.toMatch(privateFormat)
      for (const value of ['52000.5', '9810.01', '1234.01']) expect(text, format).toContain(value)
    }
  })
})
