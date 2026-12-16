// REQ-034 — ADR-0101 (Selbstständige) and REQ-015 as amended — real Postgres, real HTTP against `buildApp()`.
// Proves what only the database can: the append-only trigger on entries, lines and the log (UPDATE and
// DELETE refused, the Festschreibung only forward), the erasure path that the trigger lets through,
// ciphertext at rest, the hash chain over the stored rows, the switch, and the self-employment tier.
//
// The cleanup removes only the rows of the accounts this file created (under the erasure grant), never
// anything else in the database it runs against.
import { generateKey, getMessageKeyFingerprint, parseKeySync } from '@47ng/cloak'
import { Prisma, PrismaClient } from '@prisma/client'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { backfillTaxMoney } from '../../src/prisma/tax-money-backfill.js'
import { resolveFieldEncryptionKey } from '../../src/prisma/field-encryption-key.js'
import { prismaRotationStore, rotateFieldEncryption, rotationKeys } from '../../src/prisma/field-key-rotation.js'
import { baseUrl, prisma, signUp, useAcceptanceServer } from '../support/acceptance-server.js'
import { createDatabaseAdapter } from '../../src/common/database-adapter.js'

const ALLOWED_ORIGIN = 'https://allowed.example.com'
/** The table owner, as the migration job connects; the server's client runs as `steuereule_app` (P11). */
const owner = new PrismaClient({ adapter: createDatabaseAdapter() })
afterAll(() => owner.$disconnect())
const YEAR = 2025
const created: string[] = []

const sale = {
  date: '2025-03-01',
  documentNumber: 'RE-2025-001',
  text: 'Honorar Projekt A',
  lines: [
    { account: '1200', side: 'debit', amount: 119000 },
    { account: '8400', side: 'credit', amount: 119000, taxKey: 'ust19' },
  ],
}

describe('REQ-034 — Selbstständige (ADR-0101) against the real server and database', () => {
  useAcceptanceServer({
    env: {
      GUEST_SESSION_SECRET: 'req-029-secret',
      BETTER_AUTH_SECRET: 'req-029-better-auth-secret-0123456789',
      BETTER_AUTH_URL: 'http://127.0.0.1:39995',
      CORS_ALLOWED_ORIGINS: ALLOWED_ORIGIN,
      PAYMENT_FAKE_PROVIDER: '1',
      SELBSTSTAENDIGE_ENABLED: 'true',
    },
    cleanup: async () => {
      if (created.length === 0) return
      const ids = created.splice(0)
      await prisma.$transaction(async (tx) => {
        // The only way past the book's append-only triggers: the database's own erasure grant for these owners.
        await tx.$executeRaw`SELECT app_rls.allow_erasure(${ids}::text[])`
        await tx.payrollRun.deleteMany({ where: { userId: { in: ids } } })
        await tx.journalLine.deleteMany({ where: { userId: { in: ids } } })
        await tx.journalEntry.deleteMany({ where: { userId: { in: ids } } })
        await tx.ledgerLogRecord.deleteMany({ where: { userId: { in: ids } } })
        await tx.bankTransaction.deleteMany({ where: { userId: { in: ids } } })
        await tx.ledger.deleteMany({ where: { userId: { in: ids } } })
        await tx.businessProfile.deleteMany({ where: { userId: { in: ids } } })
        await tx.fixedAsset.deleteMany({ where: { userId: { in: ids } } })
        await tx.interviewAnswer.deleteMany({ where: { userId: { in: ids } } })
        await tx.taxYear.deleteMany({ where: { userId: { in: ids } } })
        await tx.taxDataAccessLog.deleteMany({ where: { userId: { in: ids } } })
        await tx.unlock.deleteMany({ where: { userId: { in: ids } } })
        await tx.session.deleteMany({ where: { userId: { in: ids } } })
        await tx.account.deleteMany({ where: { userId: { in: ids } } })
        await tx.user.deleteMany({ where: { id: { in: ids } } })
      })
    },
  })

  async function selfEmployed(email: string): Promise<{ cookie: string; userId: string }> {
    const account = await signUp(email)
    created.push(account.userId)
    const answer = (questionId: string, value: string) =>
      fetch(`${baseUrl}/v1/steuerjahre/${YEAR}/interview/antworten`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: account.cookie, origin: ALLOWED_ORIGIN },
        body: JSON.stringify({ questionId, value }),
      })
    expect((await answer('job', 'Selbstständig')).status).toBe(200)
    return account
  }

  const call = (cookie: string, method: string, path: string, body?: unknown) =>
    fetch(`${baseUrl}/v1/steuerjahre/${YEAR}/selbststaendig${path}`, {
      method,
      headers: { cookie, origin: ALLOWED_ORIGIN, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })

  it('keeps CHF originals out of euro bookings for business text and XML uploads', async () => {
    const { cookie } = await selfEmployed('req034-invoices@example.com')
    const upload = async (rawText: string, tagged: boolean, stageDraft = true) => {
      const response = await fetch(baseUrl + '/v1/belege/parse', {
        method: 'POST', headers: { cookie, origin: ALLOWED_ORIGIN, 'content-type': 'application/json', ...(tagged && { 'x-tax-money': 'minor-v1' }) },
        body: JSON.stringify({ kind: 'geschaeftsbeleg', fileName: 'beleg.pdf', taxYear: YEAR, rawText, stageDraft }),
      })
      expect(response.status).toBe(200)
      return response.json()
    }
    const chf = { parsed: { amountEur: null, originalAmount: { rappen: 123401 }, suggestedScreen: null }, stagedAction: null }
    const xml = '<Invoice><DocumentCurrencyCode>CHF</DocumentCurrencyCode><LegalMonetaryTotal><PayableAmount currencyID="CHF">1234.01</PayableAmount></LegalMonetaryTotal></Invoice>'
    expect(await upload(xml, false)).toMatchObject(chf)
    expect(await upload("Rechnung\nGesamt CHF 1'234.01", true)).toMatchObject(chf)
    expect(await upload(xml.replace('currencyID="CHF"', 'currencyID="EUR"'), true)).toMatchObject({ parsed: { amountEur: null }, stagedAction: null })
    const euro = { cent: 123401 }
    expect(await upload('Alle Beträge in EUR\nSumme 1.000,00\nGesamtbetrag 1.234,01', true, false)).toMatchObject({ parsed: { amountEur: euro, originalAmount: euro } })
    expect(await upload('Alle Beträge in CHF\nTotal 1’234.01', true)).toMatchObject(chf)
    expect(await upload('Rechnungsbetrag 1.234,01', true)).toMatchObject({ stagedAction: null, parsed: { amountEur: null } })
    expect(await upload(xml.replaceAll('CHF', 'EUR'), false, false)).toMatchObject({ parsed: { amountEur: 1234.01, originalAmount: euro } })
    expect(await upload('Übersetzung\nGesamt 1.234,01 EUR', true)).toMatchObject({ parsed: { amountEur: euro, originalAmount: euro }, stagedAction: expect.anything() })
  })

  it('posts the same unrounded kilometre fraction that the car logbook previews', async () => {
    const { cookie } = await selfEmployed('req034-logbook@example.com')
    const url = baseUrl + '/v1/steuerjahre/' + YEAR + '/selbststaendig/firmenwagen'
    const headers = { cookie, origin: ALLOWED_ORIGIN, 'content-type': 'application/json', 'x-tax-money': 'minor-v1' }
    const base = { drive: 'verbrenner', acquired: '2024-01-01', monthsInBusiness: 12, method: 'fahrtenbuch', businessShareOver50: true, privateKm: 1234, totalKm: 31234 }
    const tagged = { ...base, listPriceGrossEur: { cent: 4500001 }, totalCostsEur: { cent: 1234567 }, costsWithInputVatEur: { cent: 900000 } }
    const post = (body: unknown, path = '') => fetch(url + path, { method: 'POST', headers, body: JSON.stringify(body) })
    const preview = await post(tagged)
    expect(preview.status).toBe(200)
    expect(await preview.json()).toMatchObject({ privateUseEur: { cent: 48776 }, vat: { baseEur: { cent: 35557 }, vatEur: { cent: 6756 } } })
    const legacy = await call(cookie, 'POST', '/firmenwagen', { ...base, listPriceGrossEur: 45000.01, totalCostsEur: 12345.67, costsWithInputVatEur: 9000 })
    expect(await legacy.json()).toMatchObject({ privateUseEur: 487.76, vat: { baseEur: 355.57, vatEur: 67.56 } })
    for (const invalid of [{ totalKm: 0 }, { privateKm: 31235 }, { privateKm: -1 }, { privateKm: 0.1 }, { privateShare: 0.04 }]) {
      expect((await post({ ...tagged, ...invalid }, '/buchen')).status).toBe(400)
    }
    const posted = await post(tagged, '/buchen')
    expect(posted.status).toBe(201)
    expect(await posted.json()).toMatchObject([{ lines: expect.arrayContaining([
      expect.objectContaining({ amount: 55532 }), expect.objectContaining({ amount: 35557 }),
      expect.objectContaining({ amount: 6756 }), expect.objectContaining({ amount: 13219 }),
    ]) }])
  })

  it('balances a half-cent net VAT basis in the car logbook', async () => {
    const { cookie } = await selfEmployed('req034-net-vat@example.com')
    const data = {
      drive: 'verbrenner', acquired: '2024-01-01', monthsInBusiness: 12, method: 'fahrtenbuch', businessShareOver50: false,
      privateKm: 10000, totalKm: 20000, listPriceGrossEur: 45000, totalCostsEur: 2468.01, costsWithInputVatEur: 200.05,
    }
    const posted = await call(cookie, 'POST', '/firmenwagen/buchen', data)
    expect(posted.status).toBe(201)
    expect(await posted.json()).toMatchObject([{ lines: expect.arrayContaining([
      expect.objectContaining({ amount: 125302 }), expect.objectContaining({ amount: 10003 }),
      expect.objectContaining({ amount: 1901 }), expect.objectContaining({ amount: 113398 }),
    ]) }])
  })

  it('preserves the residual cent in a car logbook, including the private withdrawal, without rescaling v1', async () => {
    const { cookie } = await selfEmployed('req034-car@example.com')
    const url = baseUrl + '/v1/steuerjahre/' + YEAR + '/selbststaendig/firmenwagen'
    const headers = { cookie, origin: ALLOWED_ORIGIN, 'content-type': 'application/json', 'x-tax-money': 'minor-v1' }
    const base = { drive: 'verbrenner', acquired: '2024-01-01', monthsInBusiness: 12, method: 'fahrtenbuch', businessShareOver50: false, privateShare: 0.5 }
    const tagged = { ...base, listPriceGrossEur: { cent: 4500001 }, totalCostsEur: { cent: 246801 } }
    const post = (body: unknown, path = '') => fetch(url + path, { method: 'POST', headers, body: JSON.stringify(body) })
    expect(await (await post(tagged)).json()).toMatchObject({ privateUseEur: { cent: 123401 }, assessedListPriceEur: { cent: 4500000 } })
    const legacy = await call(cookie, 'POST', '/firmenwagen', { ...base, listPriceGrossEur: 45000, totalCostsEur: 2468.01 })
    expect(await legacy.json()).toMatchObject({ privateUseEur: 1234.01, assessedListPriceEur: 45000 })
    for (const value of [246801, { cent: 2468.01 }, { rappen: 246801 }]) {
      expect((await post({ ...tagged, totalCostsEur: value })).status).toBe(400)
    }
    const posted = await post(tagged, '/buchen')
    expect(posted.status).toBe(201)
    expect(await posted.json()).toMatchObject([{ lines: [{ amount: 123401 }, { amount: 123401 }] }])
  })

  it('keeps payroll cents and employee counts separate across both stored formats', async () => {
    const { userId, cookie } = await selfEmployed('req034-payroll@example.com')
    const url = baseUrl + '/v1/steuerjahre/' + YEAR + '/selbststaendig/lohn'
    const headers = { cookie, origin: ALLOWED_ORIGIN, 'content-type': 'application/json', 'x-tax-money': 'minor-v1' }
    const base = { kind: 'regulaer', employee: 'A', month: 1 }
    try {
      vi.stubEnv('TAX_MONEY_STORAGE', undefined)
      expect((await call(cookie, 'POST', '/lohn', { ...base, grossEur: 1234.01, wageTaxEur: 100.01, bavSupportEur: 100.01 })).ok).toBe(true)
      vi.stubEnv('TAX_MONEY_STORAGE', 'minor-v1')
      const post = (support: number) => fetch(url, { method: 'POST', headers, body: JSON.stringify({
        ...base, month: 2, grossEur: { cent: 123401 }, wageTaxEur: { cent: 20002 }, bavSupportEur: { cent: support },
      }) })
      expect((await post(18799)).ok).toBe(true)
      expect((await post(1)).ok).toBe(false)
      const rows = await prisma.payrollRun.findMany({ where: { userId }, orderBy: { month: 'asc' } })
      expect(rows).toHaveLength(2)
      expect(JSON.parse(rows[0]!.amounts)).toMatchObject({ grossEur: 1234.01, wageTaxEur: 100.01 })
      expect(rows[1]!.amounts).toMatch(/^pay1:/)
      expect(JSON.parse(rows[1]!.amounts.slice(5))).toMatchObject({ grossEur: 123401, netEur: 103399, wageTaxEur: 20002, bavSupportEur: 18799 })
      const store = prismaRotationStore(owner)
      const keys = rotationKeys(resolveFieldEncryptionKey(process.env))
      const scope = { ownerIds: [userId] }
      expect(await backfillTaxMoney(store, keys, scope)).toMatchObject({ pending: 1, changed: 0, unreadable: 0 })
      const apply = { ...scope, apply: true }
      expect(await backfillTaxMoney(store, keys, apply)).toMatchObject({ changed: 1, unreadable: 0 })
      const migrated = await prisma.payrollRun.findUniqueOrThrow({ where: { id: rows[0]!.id } })
      expect(migrated.amounts).toMatch(/^pay1:/)
      expect(JSON.parse(migrated.amounts.slice(5))).toMatchObject({ grossEur: 123401, netEur: 113400, wageTaxEur: 10001, bavSupportEur: 10001 })
      expect(await backfillTaxMoney(store, keys, apply)).toMatchObject({ changed: 0, unreadable: 0 })
      const current = await (await fetch(url, { headers })).json()
      expect(current).toMatchObject({ runs: [{ netEur: { cent: 113400 } }, { netEur: { cent: 103399 } }],
        wageTaxReturns: [{ kennzahlen: { 86: 1, 90: 1, 42: { cent: 30003 }, 45: { cent: 28800 }, 83: { cent: 1203 } } }] })
      vi.stubEnv('TAX_MONEY_STORAGE', undefined)
      expect(await (await call(cookie, 'GET', '/lohn')).json()).toMatchObject({
        runs: [{ netEur: 1134 }, { netEur: 1033.99 }], wageTaxReturns: [{ kennzahlen: { 86: 1, 90: 1, 42: 300.03, 45: 288, 83: 12.03 } }],
      })
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('recovers historic fractional inputs at their posted cents without accepting new fractions', async () => {
    const { userId, cookie } = await selfEmployed('req034-historical@example.com')
    const url = baseUrl + '/v1/steuerjahre/' + YEAR + '/selbststaendig/lohn'
    const headers = { cookie, origin: ALLOWED_ORIGIN, 'content-type': 'application/json', 'x-tax-money': 'minor-v1' }
    try {
      vi.stubEnv('TAX_MONEY_STORAGE', undefined)
      for (const [month, grossEur, wageTaxEur, postedGross, postedTax] of [
        [1, 2500.005, 250.004, 2500.01, 250], [2, 0.1 + 0.2, 0.1, 0.3, 0.1],
      ] as const) {
        const base = { kind: 'regulaer', employee: 'A', month }
        expect((await call(cookie, 'POST', '/lohn', { ...base, grossEur: postedGross, wageTaxEur: postedTax })).ok).toBe(true)
        const row = await prisma.payrollRun.findFirstOrThrow({ where: { userId, month } })
        const amounts = JSON.stringify({ ...JSON.parse(row.amounts), grossEur, wageTaxEur })
        await prisma.payrollRun.update({ where: { id: row.id }, data: { amounts } })
      }
      vi.stubEnv('TAX_MONEY_STORAGE', 'minor-v1')
      const expected = [
        { grossEur: { cent: 250001 }, wageTaxEur: { cent: 25000 }, netEur: { cent: 225001 } },
        { grossEur: { cent: 30 }, wageTaxEur: { cent: 10 }, netEur: { cent: 20 } },
      ]
      expect(await (await fetch(url, { headers })).json()).toMatchObject({ runs: expected })
      expect(await (await call(cookie, 'GET', '/lohn')).json()).toMatchObject({ runs: [{ grossEur: 2500.01 }, { grossEur: 0.3 }] })
      const add = (cent: number) => fetch(url, { method: 'POST', headers, body: JSON.stringify({
        kind: 'minijob', employee: 'B', month: 3, grossEur: { cent },
      }) })
      expect((await add(2500.1)).status).toBe(400)
      expect((await add(2500)).ok).toBe(true)
      const store = prismaRotationStore(owner)
      const keys = rotationKeys(resolveFieldEncryptionKey(process.env))
      const scope = { ownerIds: [userId], apply: true }
      expect(await backfillTaxMoney(store, keys, scope)).toMatchObject({ changed: 2, unreadable: 0 })
      expect(await backfillTaxMoney(store, keys, scope)).toMatchObject({ changed: 0, unreadable: 0 })
      expect(await (await fetch(url, { headers })).json()).toMatchObject({ runs: [
        ...expected, { netEur: { cent: 0 }, reimbursementEur: { cent: 380 } },
      ] })
      const legacy = await (await call(cookie, 'GET', '/lohn')).json()
      expect(legacy).toMatchObject({ runs: [{ netEur: 2250.01 }, { netEur: 0.2 }, { netEur: 0, reimbursementEur: 3.8 }] })
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('preserves one cent across payroll, the ledger and the installed client', async () => {
    const { cookie } = await selfEmployed('req034-cents@example.com')
    const url = `${baseUrl}/v1/steuerjahre/${YEAR}/selbststaendig/lohn`
    const headers = { cookie, origin: ALLOWED_ORIGIN, 'x-tax-money': 'minor-v1' }
    const add = (grossEur: unknown) => fetch(url, {
      method: 'POST', headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({ month: 2, kind: 'regulaer', employee: 'A', grossEur, wageTaxEur: { cent: 19001 } }),
    })
    for (const bad of [1234.01, 123401, { rappen: 123401 }, { cent: 123401.1 }]) expect((await add(bad)).status).toBe(400)
    const result = await add({ cent: 123401 })
    expect(result.ok).toBe(true)
    expect(await result.json()).toMatchObject({ lines: expect.arrayContaining([expect.objectContaining({ amount: 123401 })]) })
    const current = await fetch(url, { headers })
    expect(current.headers.get('x-tax-money')).toBe('minor-v1')
    expect(await current.json()).toMatchObject({
      runs: [{ grossEur: { cent: 123401 }, wageTaxEur: { cent: 19001 }, month: 2 }],
      wageTaxReturns: expect.arrayContaining([expect.objectContaining({ kennzahlen: expect.objectContaining({ 86: 1, 42: { cent: 19001 } }) })]),
    })
    const legacy = await call(cookie, 'GET', '/lohn')
    expect(await legacy.json()).toMatchObject({ runs: [{ grossEur: 1234.01, wageTaxEur: 190.01, month: 2 }] })
  })

  it('skips new zero rows, keeps valid rows and lets the owner ignore legacy zero rows', async () => {
    const { cookie, userId } = await selfEmployed('req034-zero@example.com')
    const entry = (value: string) => `<Ntry><Amt Ccy="EUR">${value}</Amt><CdtDbtInd>CRDT</CdtDbtInd><BookgDt><Dt>2025-03-03</Dt></BookgDt></Ntry>`
    const content = `<Document><BkToCstmrStmt><Stmt>${entry('0.00')}${entry('2.01')}</Stmt></BkToCstmrStmt></Document>`
    const upload = () => call(cookie, 'POST', '/bank/import', { format: 'camt053', content })
    expect(await (await upload()).json()).toMatchObject({ added: 1, skippedZero: 1, duplicates: 0 })
    expect(await (await upload()).json()).toMatchObject({ added: 0, skippedZero: 1, duplicates: 1 })
    const { ledgerId, details } = await prisma.bankTransaction.findFirstOrThrow({ where: { userId } })
    const old = await prisma.bankTransaction.create({ data: { ledgerId, userId, taxYear: YEAR, fingerprint: 'zero', amount: '0', details } })
    const list = async () => (await (await call(cookie, 'GET', '/bank')).json()) as { id: string; status: string }[]
    expect(await list()).toMatchObject([{ transaction: { amount: 201 } }, { transaction: { amount: 0 } }])
    const refused = await call(cookie, 'POST', `/bank/${old.id}/buchen`, { account: '8400' })
    expect(refused.status).toBe(400)
    expect(await refused.json()).toMatchObject({ code: 'BANK_AMOUNT_ZERO' })
    expect((await call(cookie, 'POST', `/bank/${old.id}/ignorieren`, {})).status).toBe(204)
    expect((await list()).find(row => row.id === old.id)?.status).toBe('ignoriert')
  })

  it('preserves CHF rappen and only books the converted cents once with an explicit rate', async () => {
    const { cookie } = await selfEmployed('req034-currency@example.com')
    const url = `${baseUrl}/v1/steuerjahre/${YEAR}/selbststaendig`
    const headers = { cookie, origin: ALLOWED_ORIGIN, 'content-type': 'application/json', 'x-tax-money': 'minor-v1' }
    const post = (path: string, data: unknown) => fetch(url + path, { method: 'POST', headers, body: JSON.stringify(data) })
    const content = '<Document><BkToCstmrStmt><Stmt><Ntry><Amt Ccy="CHF">100.01</Amt><CdtDbtInd>CRDT</CdtDbtInd><BookgDt><Dt>2025-03-03</Dt></BookgDt></Ntry></Stmt></BkToCstmrStmt></Document>'
    expect((await post('/bank/import', { format: 'camt053', content })).ok).toBe(true)
    const list = async () => (await (await fetch(url + '/bank', { headers })).json()) as { id: string }[]
    const rows = await list()
    expect(rows).toMatchObject([{ transaction: { currency: 'CHF', amount: 10001 } }])
    const path = `/bank/${rows[0]!.id}/buchen`
    const data = { account: '8400', text: 'Verkauf' }
    expect((await call(cookie, 'POST', path, data)).status).toBe(400)
    expect((await post(path, data)).status).toBe(400)
    expect((await post('/buchungen', { ...sale, lines: sale.lines.map(line => ({ ...line, amount: 11.5 })) })).status).toBe(400)
    const posted = await post(path, { ...data, eurPerChf: '1.065' })
    expect(posted.ok).toBe(true)
    const expected = { lines: [{ amount: 10651 }, { amount: 10651 }] }
    expect(await posted.json()).toMatchObject(expected)
    expect((await post(path, { ...data, eurPerChf: '1.065' })).status).toBe(409)
    expect(await (await call(cookie, 'GET', '/buch')).json()).toMatchObject({ entries: [expected] })
    expect(await (await fetch(url + '/buch', { headers })).json()).toMatchObject({ entries: [expected] })
    expect(await list()).toMatchObject([{ status: 'gebucht', transaction: { currency: 'CHF', amount: 10001 } }])
  })

  it('allows the second business when only the spouse declared self-employment', async () => {
    const { cookie, userId } = await signUp('req034-spouse@example.com')
    created.push(userId)
    for (const [questionId, value] of Object.entries({ job: 'Angestellt', ausland: 'Nein', kinder: 'Nein', familienstand: 'Verheiratet', 'partner-job': 'Selbstständig' })) {
      const result = await fetch(`${baseUrl}/v1/steuerjahre/${YEAR}/interview/antworten`, {
        method: 'POST', headers: { 'content-type': 'application/json', cookie, origin: ALLOWED_ORIGIN },
        body: JSON.stringify({ questionId, value }),
      })
      expect(result.status).toBe(200)
    }
    expect((await call(cookie, 'PUT', '?person=B', { confirmedKind: 'gewerbe', multiplierOverride: 400 })).status).toBe(200)
    expect(await (await call(cookie, 'GET', '?person=B')).json()).toMatchObject({ confirmedKind: 'gewerbe' })
    expect(await (await call(cookie, 'GET', '')).json()).toMatchObject({ confirmedKind: null })
    const headers = { cookie, origin: ALLOWED_ORIGIN, 'content-type': 'application/json' }
    const rawText = 'Übersetzung\nRechnung Nr. RE-17\nRechnungsdatum: 02.04.2025\nGesamtbetrag 119,01 EUR\nUSt 19 %'
    const parsed = await fetch(baseUrl + '/v1/belege/parse', {
      method: 'POST', headers,
      body: JSON.stringify({ kind: 'geschaeftsbeleg', fileName: 'beleg.pdf', person: 'B', taxYear: YEAR, rawText }),
    })
    expect(parsed.status).toBe(200)
    const { stagedAction } = await parsed.json() as { stagedAction: { instance: string; actionId: string } }
    expect(stagedAction?.instance).toMatch(/^betrieb-B1-/)
    const act = (verb: string) => fetch(`${baseUrl}/v1/steuerjahre/${YEAR}/advisor/actions/${stagedAction.actionId}/${verb}`, { method: 'POST', headers, body: '{}' })
    const book = async (person: string) => (await (await call(cookie, 'GET', '/buch?person=' + person)).json() as { entries: unknown[] }).entries
    expect((await act('apply')).status).toBe(200)
    expect(await book('B')).toHaveLength(1)
    expect(await book('A')).toHaveLength(0)
    expect((await act('undo')).status).toBe(200)
    expect(await book('B')).toHaveLength(2)
    expect(await book('A')).toHaveLength(0)
  })

  it('round-trips the business profile including loss arrays, partnerships and special tariffs across contracts', async () => {
    const { cookie } = await selfEmployed('req034-profile@example.com')
    const url = `${baseUrl}/v1/steuerjahre/${YEAR}/selbststaendig`
    const headers = { cookie, origin: ALLOWED_ORIGIN, 'content-type': 'application/json', 'x-tax-money': 'minor-v1' }
    const input = {
      confirmedKind: 'gewerbe', multiplierOverride: 400,
      vatPeriodFacts: { period: 'monat', extension: true, specialPrepaymentEur: 1.01 },
      tradeTaxInputs: { financing: { debtChargesEur: 11.11 }, einheitswertEur: 50000.5, otherAdditionsEur: 100.01, otherDeductionsEur: 100.01, lossCarriedForwardEur: 0.01 },
      lossFacts: { carriedForwardEur: 10.01, roomEur: [0.01, 123.45] },
      partnershipShares: [{ name: 'GbR', kind: 'gewerbe', profitEur: -1.23, baseAmountEur: 2.01, tradeTaxEur: 8.04 }],
      disposalFacts: { kind: 'aufgabe', date: '2025-11-03', priceEur: 10.02, costsEur: 0.01, capitalAccountEur: 1, allowance: false, method: 'fuenftel' },
      retainedFacts: { requestedEur: 2.01 },
    }
    expect((await call(cookie, 'PUT', '', input)).status).toBe(200)
    const get = async (path: string) => (await fetch(url + path, { headers })).json()
    expect(await get('')).toMatchObject({
      vatPeriodFacts: { specialPrepaymentEur: { cent: 101 } },
      tradeTaxInputs: { financing: { debtChargesEur: { cent: 1111 } } },
      lossFacts: { carriedForwardEur: { cent: 1001 }, roomEur: [{ cent: 1 }, { cent: 12345 }] },
      partnershipShares: [{ profitEur: { cent: -123 } }], retainedFacts: { requestedEur: { cent: 201 } },
    })
    expect(await get('/sondertarife')).toMatchObject({ disposal: { taxableGainEur: { cent: 901 } } })
    const trade = await get('/gewerbesteuer')
    // Walk the actual response too. Schema-only probes cannot see undeclared fields.
    function verifyCounts(value: unknown, path = '') {
      if (typeof value === 'number') {
        expect(path).toMatch(/\.(cent|percent|multiplierPercent|tableYear)$/)
      } else if (value && typeof value === 'object') {
        for (const [key, entry] of Object.entries(value)) verifyCounts(entry, path + '.' + key)
      }
    }
    verifyCounts(trade)
    expect(trade).toMatchObject({
      result: { lossRemainingEur: { cent: 1 } },
      inputs: { financing: { debtChargesEur: { cent: 1111 } }, einheitswertEur: { cent: 5000050 },
        otherAdditionsEur: { cent: 10001 }, otherDeductionsEur: { cent: 10001 }, lossCarriedForwardEur: { cent: 1 } },
    })
    expect(await (await call(cookie, 'GET', '/gewerbesteuer')).json()).toMatchObject({ inputs: input.tradeTaxInputs })
    const put = (amount: unknown) => fetch(url, { method: 'PUT', headers, body: JSON.stringify({ lossFacts: { roomEur: [amount, { cent: 5 }] } }) })
    for (const bad of [12, { cent: 0.5 }, { rappen: 1 }]) expect((await put(bad)).status).toBe(400)
    expect((await put({ cent: 99 })).status).toBe(200)
    expect(await (await call(cookie, 'GET', '')).json()).toMatchObject({
      lossFacts: { carriedForwardEur: 10.01, roomEur: [0.99, 0.05] }, partnershipShares: input.partnershipShares, disposalFacts: input.disposalFacts,
    })
  })

  it('keeps the cent in VAT turnover, rounds the period basis only, and tags every monetary figure', async () => {
    const { cookie } = await selfEmployed('req034-vat@example.com')
    const url = `${baseUrl}/v1/steuerjahre/${YEAR}/selbststaendig/umsatzsteuer`
    const headers = { cookie, origin: ALLOWED_ORIGIN, 'x-tax-money': 'minor-v1' }
    expect((await call(cookie, 'PUT', '', { vatPeriodFacts: { period: 'monat' }, vatPrepaymentsCents: 19001 })).status).toBe(200)
    expect((await call(cookie, 'POST', '/buchungen', { ...sale, lines: sale.lines.map(line => ({ ...line, amount: 119001 })) })).status).toBe(201)
    const tagged = await fetch(url, { headers })
    expect(await tagged.json()).toMatchObject({
      figures: {
        taxableNetEur: { standard: { cent: 100001 } }, intraEuAcquisitionNetEur: { standard: { cent: 0 } },
        euServicesNetEur: { cent: 0 }, reverseChargeEuServicesNetEur: { cent: 0 }, reverseChargeOtherNetEur: { cent: 0 },
        reverseChargeEuServicesReducedNetEur: { cent: 0 }, reverseChargeOtherReducedNetEur: { cent: 0 },
      },
      result: { outputVat: { standard: { cent: 19000 } }, prepaymentsEur: { cent: 19001 }, balanceEur: { cent: -1 } },
    })
    expect(await (await call(cookie, 'GET', '/umsatzsteuer')).json()).toMatchObject({
      figures: { taxableNetEur: { standard: 1000.01 }, euServicesNetEur: 0 }, result: { prepaymentsEur: 190.01, balanceEur: -0.01 },
    })
    const period = await (await fetch(url + '/voranmeldungen', { headers })).json() as { periods: unknown[] }
    expect(period.periods[2]).toMatchObject({ kennzahlen: { '81': { cent: 100000 }, '83': { cent: 19000 } } })
  })

  it('isolates malformed legacy AfA, never posts a partial register, and accepts an explicit correction', async () => {
    const { cookie, userId } = await selfEmployed('req034-old-assets@example.com')
    const asset = { label: 'Drucker', account: '0440', acquisitionDate: '2025-01-03', acquisitionCostCents: 123401, method: 'linear', usefulLifeYears: 2 }
    const byYear = { 2025: 100 }
    const legacy = [
      { byYear, priorYearProfitEur: null }, { byYear, priorYearProfitEur: 1234.567 }, { byYear, costReduction: null },
      { byYear: { 2025: 100.5 } }, { byYear: { 2025: -100 } },
    ]
    const ids: string[] = []
    for (const [index, facts] of legacy.entries()) {
      const creation = await call(cookie, 'POST', '/anlagen', { ...asset, label: 'Drucker ' + index, specialDepreciation: { byYear, priorYearProfitEur: null, costReduction: null } })
      expect(creation.status).toBe(201)
      const { id } = await creation.json() as { id: string }
      ids.push(id)
      await prisma.fixedAsset.update({ where: { userId, id }, data: { specialDepreciation: JSON.stringify(facts) } })
    }
    const list = async () => (await (await call(cookie, 'GET', '/anlagen')).json()) as {
      records: { id: string; specialDepreciation: string; specialDepreciationNeedsReview?: boolean }[]; register: { rows: { id: string }[] }
    }
    const result = await list()
    expect(result.records).toHaveLength(5)
    expect(result.register.rows.map(r => r.id).sort()).toEqual(ids.slice(0, 3).sort())
    expect(JSON.parse(result.records.find(r => r.id === ids[1])!.specialDepreciation).priorYearProfitEur).toBe(1234.57)
    expect(result.records.filter(r => r.specialDepreciationNeedsReview).map(r => r.id).sort()).toEqual(ids.slice(3).sort())
    expect((await call(cookie, 'GET', '/firmenwagen/buchwerte')).status).toBe(200)
    expect((await call(cookie, 'POST', '/anlagen/abschreibung', {})).status).toBe(400)
    for (const id of ids.slice(3)) {
      expect((await prisma.fixedAsset.findUniqueOrThrow({ where: { id } })).specialDepreciation).toBe(JSON.stringify(legacy[ids.indexOf(id)]))
      const patch = { specialDepreciation: { byYear, priorYearProfitEur: null, costReduction: null } }
      expect((await call(cookie, 'PUT', '/anlagen/' + id + '/angaben', patch)).status).toBe(200)
    }
    expect((await list()).register.rows).toHaveLength(5)
  })

  it('returns the closing profit and special depreciation inputs in the appropriate contract', async () => {
    const { cookie } = await selfEmployed('req034-assets@example.com')
    const url = `${baseUrl}/v1/steuerjahre/${YEAR}/selbststaendig`
    const headers = { cookie, origin: ALLOWED_ORIGIN, 'content-type': 'application/json', 'x-tax-money': 'minor-v1' }
    const lines = sale.lines.map(line => ({ ...line, amount: 123401, taxKey: 'none' }))
    expect((await call(cookie, 'POST', '/buchungen', { ...sale, lines })).status).toBe(201)
    const closing = await fetch(url + '/abschluss', { headers })
    expect(await closing.json()).toMatchObject({ euer: { profit: { profitEur: { cent: 123401 }, lines: [{ amountEur: { cent: 123401 } }] } } })
    expect(await (await call(cookie, 'GET', '/abschluss')).json()).toMatchObject({ euer: { profit: { profitEur: 1234.01 } } })
    const asset = { label: 'Drucker', account: '0440', acquisitionDate: '2025-01-03', acquisitionCostCents: 123401, method: 'linear', usefulLifeYears: 2 }
    const create = (priorYearProfitEur: unknown, amount = 1) => fetch(url + '/anlagen', {
      method: 'POST', headers, body: JSON.stringify({ ...asset, specialDepreciation: { byYear: { 2025: amount }, priorYearProfitEur } }),
    })
    for (const bad of [1234.01, { cent: 20000001 }, { cent: 0.1 }, { rappen: 123401 }]) expect((await create(bad)).status).toBe(400)
    expect((await create({ cent: 123401 }, 0.5)).status).toBe(400)
    expect((await create({ cent: 123401 })).status).toBe(201)
    const legacy = await call(cookie, 'POST', '/anlagen', { ...asset, specialDepreciation: { byYear: { 2025: 1 }, priorYearProfitEur: 1234.01 } })
    expect(legacy.status).toBe(201)
    const result = await (await call(cookie, 'GET', '/anlagen')).json() as { records: { specialDepreciation: string }[] }
    expect(result.records.map(record => JSON.parse(record.specialDepreciation).priorYearProfitEur)).toEqual([1234.01, 1234.01])
  })

  it('posts an entry with its VAT line, stores amounts and texts as ciphertext, and keeps the chain intact', async () => {
    const { cookie, userId } = await selfEmployed('req029-book@example.com')
    expect((await call(cookie, 'POST', '/buchungen', sale)).status).toBe(201)
    const book = (await (await call(cookie, 'GET', '/buch')).json()) as { integrity: { ok: boolean }; entries: { lines: unknown[] }[] }
    expect(book.integrity.ok).toBe(true)
    expect(book.entries[0]?.lines).toHaveLength(3)
    const rows = await prisma.$queryRaw<{ betrag: string }[]>`SELECT z."betrag" FROM "Buchungszeile" z WHERE z."userId" = ${userId}`
    expect(rows.map((r) => r.betrag)).not.toContain('119000')
    const texts = await prisma.$queryRaw<{ buchungstext: string }[]>`SELECT "buchungstext" FROM "Buchung" WHERE "userId" = ${userId}`
    expect(texts[0]?.buchungstext).not.toBe('Honorar Projekt A')
  })

  it('the database refuses UPDATE and DELETE of entries, lines and the log, and a lock moving back', async () => {
    const { cookie, userId } = await selfEmployed('req029-trigger@example.com')
    await call(cookie, 'POST', '/buchungen', sale)
    await expect(prisma.$executeRaw`UPDATE "Buchung" SET "datum" = '2025-03-02' WHERE "userId" = ${userId}`).rejects.toThrow(/append-only/)
    await expect(prisma.$executeRaw`DELETE FROM "Buchungszeile" WHERE "userId" = ${userId}`).rejects.toThrow(/append-only/)
    await expect(prisma.$executeRaw`UPDATE "Buchungsprotokoll" SET "hash" = 'x' WHERE "userId" = ${userId}`).rejects.toThrow(/append-only/)
    expect((await call(cookie, 'POST', '/festschreibung', { through: '2025-03-31' })).status).toBe(200)
    await expect(prisma.$executeRaw`UPDATE "Buch" SET "festgeschriebenBis" = '2025-01-31' WHERE "userId" = ${userId}`).rejects.toThrow(/only moves forward/)
    expect((await call(cookie, 'POST', '/buchungen', { ...sale, documentNumber: 'RE-2' })).status).toBe(400)
  })

  // Key rotation (ADR-0008, migration 20261204090000_field_key_rotation): the trigger lets the encrypted columns of
  // the book move to a new key under `steuereule.reencryption`, nothing else; the chain over the clear text holds.
  it('a key rotation re-encrypts entries, lines and the log; under the rotation flag nothing else may change', async () => {
    const { cookie, userId } = await selfEmployed('req029-rotation@example.com')
    expect((await call(cookie, 'POST', '/buchungen', sale)).status).toBe(201)
    const current = resolveFieldEncryptionKey(process.env).encryptionKey
    const next = generateKey()
    // The rotation runs as the migration login (the table owner), never as the API's runtime role.
    const store = prismaRotationStore(owner)
    const fingerprints = async () =>
      (
        await prisma.$queryRaw<{ v: string }[]>`
          SELECT "betrag" AS v FROM "Buchungszeile" WHERE "userId" = ${userId}
          UNION ALL SELECT "buchungstext" FROM "Buchung" WHERE "userId" = ${userId}
          UNION ALL SELECT "inhalt" FROM "Buchungsprotokoll" WHERE "userId" = ${userId}`
      ).map((row) => getMessageKeyFingerprint(row.v))

    const forward = await rotateFieldEncryption(store, rotationKeys({ encryptionKey: next, decryptionKeys: [current] }), { ownerIds: [userId] })
    expect(forward.every((count) => count.unknownKey === 0 && count.retired === 0)).toBe(true)
    expect(new Set(await fingerprints())).toEqual(new Set([parseKeySync(next).fingerprint]))

    const underFlag = (client: { $transaction: PrismaClient['$transaction'] }, statement: (tx: Prisma.TransactionClient) => Promise<unknown>) =>
      client.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('steuereule.system', 'test-fixture', true), set_config('steuereule.reencryption', 'on', true)`
        await statement(tx)
      })
    // Not even the owner may change a column that is not encrypted under the flag.
    await expect(underFlag(owner, (tx) => tx.$executeRaw`UPDATE "Buchung" SET "datum" = '2025-03-02' WHERE "userId" = ${userId}`)).rejects.toThrow(/append-only/)
    // The API's runtime role may not use the flag at all, not even for an encrypted column.
    await expect(underFlag(prisma as never, (tx) => tx.$executeRaw`UPDATE "Buchung" SET "buchungstext" = "buchungstext" WHERE "userId" = ${userId}`)).rejects.toThrow(/append-only/)

    // Back to the key the server runs with: the book reads as before and its chain verifies.
    await rotateFieldEncryption(store, rotationKeys({ encryptionKey: current, decryptionKeys: [next] }), { ownerIds: [userId] })
    expect(new Set(await fingerprints())).toEqual(new Set([parseKeySync(current).fingerprint]))
    const book = (await (await call(cookie, 'GET', '/buch')).json()) as { integrity: { ok: boolean }; entries: { text: string }[] }
    expect(book.integrity.ok).toBe(true)
    expect(book.entries[0]?.text).toBe('Honorar Projekt A')
  })

  it('account deletion removes the book despite the trigger (erasure grant), nothing of it survives', async () => {
    const { cookie, userId } = await selfEmployed('req029-delete@example.com')
    await call(cookie, 'POST', '/buchungen', sale)
    const response = await fetch(`${baseUrl}/v1/account`, { method: 'DELETE', headers: { cookie, origin: ALLOWED_ORIGIN, 'content-type': 'application/json' }, body: JSON.stringify({ confirm: true }) })
    expect([200, 204]).toContain(response.status)
    const left = await prisma.$queryRaw<{ n: bigint }[]>`SELECT (SELECT count(*) FROM "Buchung" WHERE "userId" = ${userId}) + (SELECT count(*) FROM "Buchungszeile" WHERE "userId" = ${userId}) + (SELECT count(*) FROM "Buchungsprotokoll" WHERE "userId" = ${userId}) + (SELECT count(*) FROM "Buch" WHERE "userId" = ${userId}) AS n`
    expect(Number(left[0]?.n)).toBe(0)
  })

  it('the fill-in help is behind the self-employment tier; the fake provider sells it', async () => {
    const { cookie, userId } = await selfEmployed('req029-tier@example.com')
    await call(cookie, 'POST', '/buchungen', sale)
    expect((await call(cookie, 'GET', '/elster/anlage-euer')).status).toBe(402)
    expect((await call(cookie, 'POST', '/checkout')).status).toBe(201)
    const [open] = await prisma.unlock.findMany({ where: { userId } })
    expect(open?.tier).toBe('selbststaendig')
    const webhook = await fetch(`${baseUrl}/v1/zahlung/stripe/webhook`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'stripe-signature': 'fake-payment-signature' },
      body: JSON.stringify({ sessionId: open!.stripeCheckoutSessionId }),
    })
    expect(webhook.status).toBe(200)
    const help = await call(cookie, 'GET', '/elster/anlage-euer')
    expect(help.status).toBe(200)
    const body = (await help.json()) as { status: string; lines: { id: string; value: unknown }[] }
    expect(body.status).toBe('published')
    expect(body.lines).toContainEqual(expect.objectContaining({ value: 1000 }))
    const tagged = await fetch(`${baseUrl}/v1/steuerjahre/${YEAR}/selbststaendig/elster/anlage-euer`, {
      headers: { cookie, origin: ALLOWED_ORIGIN, 'x-tax-money': 'minor-v1' },
    })
    expect(await tagged.json()).toMatchObject({ lines: expect.arrayContaining([expect.objectContaining({ value: { cent: 100000 } })]) })
  })

  it('switch off: the path answers 403 and the interview stops at the Gewerbe-Gate again', async () => {
    const { cookie } = await selfEmployed('req029-off@example.com')
    process.env.SELBSTSTAENDIGE_ENABLED = 'false'
    try {
      expect((await call(cookie, 'GET', '')).status).toBe(403)
      const state = (await (await fetch(`${baseUrl}/v1/steuerjahre/${YEAR}/interview`, { headers: { cookie } })).json()) as { nextStep: unknown }
      expect(state.nextStep).toEqual({ kind: 'gate', id: 'gewerbe' })
    } finally {
      process.env.SELBSTSTAENDIGE_ENABLED = 'true'
    }
  })

  // Every row of the book carries its owner, and every read and write names it (business.repository.prisma.ts).
  // The unit tests run on a fake repository, so only this file can show that a second account reaches nothing.
  it('another account sees nothing of a book and cannot dispose of its asset', async () => {
    const first = await selfEmployed('req034-owner@example.com')
    const second = await selfEmployed('req034-other@example.com')
    expect((await call(first.cookie, 'POST', '/buchungen', sale)).status).toBe(201)
    const laptop = { label: 'Laptop', account: '0490', acquisitionDate: '2025-03-14', acquisitionCostCents: 180_000, method: 'linear', usefulLifeYears: 3 }
    expect((await call(first.cookie, 'POST', '/anlagen', laptop)).status).toBe(201)
    const registerOf = async (cookie: string) => ((await (await call(cookie, 'GET', '/anlagen')).json()) as { register: { rows: { id: string }[] } }).register.rows
    const [asset] = await registerOf(first.cookie)
    expect(asset).toBeDefined()

    expect(((await (await call(second.cookie, 'GET', '/buch')).json()) as { entries: unknown[] }).entries).toEqual([])
    expect(await registerOf(second.cookie)).toEqual([])
    const disposal = await call(second.cookie, 'POST', `/anlagen/${asset!.id}/abgang`, { date: '2025-06-30' })
    expect(disposal.status).toBe(404)
    expect(((await disposal.json()) as { code?: string }).code).toBe('ASSET_NOT_FOUND')

    // The owner's asset is still there and not disposed of.
    expect((await prisma.fixedAsset.findMany({ where: { userId: first.userId } })).map((row) => row.disposal)).toEqual([null])
    expect(await prisma.fixedAsset.count({ where: { userId: second.userId } })).toBe(0)
  })

  it('the GoBD data export is the whole book in one file: an old session does not get it', async () => {
    const { cookie, userId } = await selfEmployed('req034-gobd@example.com')
    expect((await call(cookie, 'POST', '/buchungen', sale)).status).toBe(201)
    await prisma.session.updateMany({ where: { userId }, data: { createdAt: new Date(Date.now() - 10 * 60 * 1000) } })
    const refused = await call(cookie, 'GET', '/export/gobd')
    expect(refused.status).toBe(400)
    expect(((await refused.json()) as { code?: string }).code).toBe('FRESH_AUTH_REQUIRED')
  })
})
