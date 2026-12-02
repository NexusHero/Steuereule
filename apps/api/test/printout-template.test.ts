// The empty official form of a year, served without an account (GET …/ausdruck/vorlage/:formular): the name
// from the URL becomes part of a file path, and the list of forms is all that stands between the two. No test
// called the method or the route before (test audit 2026-12-02).
import type { NestFastifyApplication } from '@nestjs/platform-fastify'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrintoutService } from '../src/printout/printout.service.js'
import { buildTestApp } from './support/build-test-app.js'

process.env.GUEST_SESSION_SECRET = 'printout-template-secret'

const TEMPLATES_BASE = new URL('../assets/vordrucke/', import.meta.url)
/** Only the two template folders matter here; the collaborators are never reached. */
const service = new PrintoutService({} as never, {} as never, {} as never, {} as never, TEMPLATES_BASE)

const PDF_MAGIC = '%PDF-'
const head = (bytes: Uint8Array) => Buffer.from(bytes.subarray(0, PDF_MAGIC.length)).toString('latin1')

describe('PrintoutService.loadAcroFormTemplate', () => {
  it('returns the PDF of a form of the year', async () => {
    expect(head(await service.loadAcroFormTemplate(2025, 'anlage-n'))).toBe(PDF_MAGIC)
  })

  it.each(['../2024/anlage-n', '..%2F2024%2Fanlage-n', 'anlage-n.pdf', 'anlage-n/../anlage-kap', '/etc/passwd', '', 'nicht-vorhanden'])('refuses the name %j: it is not on the list of forms', async (formular) => {
    await expect(service.loadAcroFormTemplate(2025, formular)).rejects.toMatchObject({ code: 'VORDRUCK_UNKNOWN', kind: 'not-found' })
  })

  it('refuses a year without forms', async () => {
    await expect(service.loadAcroFormTemplate(1999, 'anlage-n')).rejects.toMatchObject({ code: 'VORDRUCKE_MISSING', kind: 'not-found' })
  })
})

describe('GET /v1/steuerjahre/:jahr/ausdruck/vorlage/:formular', () => {
  let app: NestFastifyApplication

  beforeAll(async () => {
    app = (await buildTestApp({ sessionsByToken: {} })).app
  })

  afterAll(async () => {
    await app.close()
  })

  it('serves the form to a caller without a cookie, cacheable, and sets no session for it', async () => {
    const response = await app.inject({ method: 'GET', url: '/v1/steuerjahre/2025/ausdruck/vorlage/anlage-n' })
    expect(response.statusCode).toBe(200)
    expect(response.headers['content-type']).toBe('application/pdf')
    expect(response.headers['cache-control']).toBe('public, max-age=3600')
    expect(response.rawPayload.subarray(0, PDF_MAGIC.length).toString('latin1')).toBe(PDF_MAGIC)
    expect(response.headers['set-cookie']).toBeUndefined()
  })

  it.each(['..%2F2024%2Fanlage-n', '%2e%2e%2f%2e%2e%2fpackage.json', 'anlage-n.pdf', 'nicht-vorhanden'])('answers 404 VORDRUCK_UNKNOWN for %s', async (formular) => {
    const response = await app.inject({ method: 'GET', url: `/v1/steuerjahre/2025/ausdruck/vorlage/${formular}` })
    expect(response.statusCode).toBe(404)
    expect(response.json()).toMatchObject({ code: 'VORDRUCK_UNKNOWN' })
  })
})
