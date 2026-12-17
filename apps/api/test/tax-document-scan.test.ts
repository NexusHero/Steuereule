import { taxDocumentValue } from '../src/common/tax-document-value.js'
// Reading three German tax documents through the one upload pipeline (ADR-0097): the bank's Steuerbescheinigung,
// the Rentenbezugsmitteilung and the Vorauszahlungsbescheid. Each becomes owl drafts for its mask (Zero-Write).
import { describe, expect, it } from 'vitest'
import { AuditService } from '../src/audit/audit.service.js'
import { DocumentParseRegistry } from '../src/receipt/parse/document-parse.registry.js'
import { CapitalCertificateParseStrategy } from '../src/tax-document-scan/capital-certificate.parse-strategy.js'
import { PensionNoticeParseStrategy } from '../src/tax-document-scan/pension-notice.parse-strategy.js'
import { PrepaymentNoticeParseStrategy } from '../src/tax-document-scan/prepayment-notice.parse-strategy.js'
import { buildAdvisorTestKit } from './fakes/advisor-test-kit.js'
import { FakeAuditRepository } from './fakes/fake-audit.repository.js'

const USER = 'user-a'
const YEAR = 2025

const CAPITAL = [
  'Musterbank AG',
  'Steuerbescheinigung für Privatkunden für 2025',
  'Höhe der Kapitalerträge 3.412,57 EUR',
  'Höhe des in Anspruch genommenen Sparer-Pauschbetrages 1.000,00 EUR',
  'Kapitalertragsteuer 603,14 EUR',
  'Solidaritätszuschlag 33,17 EUR',
].join('\n')

const pension = (name: string) =>
  [
    'Deutsche Rentenversicherung Bund',
    `Herrn ${name}`,
    'Mitteilung über die an die Finanzverwaltung gemeldeten Rentenbezüge (§ 22a EStG)',
    'für das Jahr 2025',
    'Leistungsart: Regelaltersrente',
    'Rentenbeginn: 01.07.2015',
    'Rentenbetrag im Jahr 2025: 18.234,56 EUR',
  ].join('\n')

const PREPAYMENT = [
  'Musterstadt, 14.02.2025',
  'Bescheid über Vorauszahlungen zur Einkommensteuer für 2025',
  '10.03.2025 1.250,00 € 0,00 €',
  '10.06.2025 1.250,00 € 0,00 €',
  '10.09.2025 1.300,00 € 0,00 €',
  '10.12.2025 1.300,00 € 0,00 €',
].join('\n')

type Draft = { screen: string; field: string; newValue: string | number; person?: string; actionId: string }

function setUp() {
  const kit = buildAdvisorTestKit()
  const registry = new DocumentParseRegistry()
  const audit = new AuditService(new FakeAuditRepository())
  const strategies = {
    capital: new CapitalCertificateParseStrategy(registry, kit.staging, audit),
    pension: new PensionNoticeParseStrategy(registry, kit.staging, audit, kit.linkService),
    prepayment: new PrepaymentNoticeParseStrategy(registry, kit.staging, audit),
  }
  const parse = async (which: keyof typeof strategies, rawText: string, extra: Record<string, unknown> = {}) => {
    const res = await strategies[which].parse(USER, { taxYear: YEAR, fileName: 'dok.pdf', rawText, textSource: 'pdf_text', ...extra } as never)
    return { res, drafts: (res.assistantMessage?.meta?.actions ?? (res.assistantMessage?.meta?.action ? [res.assistantMessage.meta.action] : [])) as unknown as Draft[] }
  }
  return { kit, parse }
}

describe('the bank’s Steuerbescheinigung (§ 45a EStG)', () => {
  it('drafts the rows it read for the capital mask and names the one it did not', async () => {
    const { kit, parse } = setUp()
    const { res, drafts } = await parse('capital', CAPITAL)
    expect(drafts.map((d) => [d.screen, d.field, d.newValue])).toEqual([
      ['kapital', 'kapitalertraege', 341200],
      ['kapital', 'sparerPauschbetrag', 100000],
      ['kapital', 'kapitalertragsteuer', 60314],
      ['kapital', 'solidaritaetszuschlag', 3317],
    ])
    expect(res.taxDocument?.notRead).toEqual(['kirchensteuer'])
    expect(res.draftsTaxYear).toBe(YEAR)
    // Zero-Write: the mask holds nothing until the drafts are taken.
    expect(await kit.capitalRepo.findForUserAndYear(USER, YEAR)).toBeNull()
    await kit.service.applyBatch(USER, YEAR, { drafts: drafts.map((d) => ({ actionId: d.actionId })) })
    expect(await kit.capitalRepo.findForUserAndYear(USER, YEAR)).toMatchObject({ kapitalertraege: 341200, kapitalertragsteuer: 60314, solidaritaetszuschlag: 3317 })
  })

  it('offers a scanned one to be checked, and stages nothing for a text it cannot read', async () => {
    const { parse } = setUp()
    const scanned = await parse('capital', CAPITAL, { textSource: 'ocr' })
    expect(scanned.res.assistantMessage?.content).toContain('prüf')
    const empty = await parse('capital', 'Steuerbescheinigung 2025')
    expect(empty.drafts).toEqual([])
    expect(empty.res.noValuesReason).toBe('nichts_erkannt')
  })
})

describe('the Rentenbezugsmitteilung (§ 22a EStG)', () => {
  it('drafts the kind, the yearly amount and the start year into the pension mask of the person named', async () => {
    const { kit, parse } = setUp()
    await kit.profileRepo.upsert(USER, { firstName: 'Kemal', lastName: 'Muster', steuerId: null, steuernummer: null })
    await kit.linkService.set(USER, YEAR, { filingType: 'zusammen' })
    await kit.linkService.updatePersonB(USER, YEAR, { firstName: 'Anna', lastName: 'Muster' })
    const { res, drafts } = await parse('pension', pension('Kemal Muster'))
    expect(drafts.map((d) => [d.screen, d.field, d.newValue, d.person ?? 'A'])).toEqual([
      ['rente', 'rentenart', 'GesetzlicheRente', 'A'],
      ['rente', 'jahresbetrag', 1823400, 'A'],
      ['rente', 'rentenbeginnJahr', '2015', 'A'],
    ])
    // The age at the start is not printed: named as not read, never guessed.
    expect(res.taxDocument?.notRead).toEqual(['alterBeiRentenbeginn', 'rentenfreibetrag'])
    const forB = await parse('pension', pension('Anna Muster'))
    expect(forB.drafts.every((d) => d.person === 'B')).toBe(true)
  })

  it('stages nothing when it is unclear whose pension it is', async () => {
    const { kit, parse } = setUp()
    await kit.profileRepo.upsert(USER, { firstName: 'Kemal', lastName: 'Muster', steuerId: null, steuernummer: null })
    const { drafts } = await parse('pension', pension('Erika Fremd'))
    expect(drafts).toEqual([])
  })
})

describe('the Vorauszahlungsbescheid (§ 37 EStG)', () => {
  it('drafts the notice date and the four amounts, and taking them fills the prepayment notice', async () => {
    const { kit, parse } = setUp()
    const { drafts } = await parse('prepayment', PREPAYMENT)
    expect(drafts.map((d) => [d.screen, d.field, d.newValue])).toEqual([
      ['vorauszahlung', 'noticeDate', '2025-02-14'],
      ['vorauszahlung', 'amount1', 125000],
      ['vorauszahlung', 'amount2', 125000],
      ['vorauszahlung', 'amount3', 130000],
      ['vorauszahlung', 'amount4', 130000],
    ])
    expect(await kit.prepaymentNoticeRepo.find(USER, YEAR)).toBeNull()
    await kit.service.applyBatch(USER, YEAR, { drafts: drafts.map((d) => ({ actionId: d.actionId })) })
    expect(await kit.prepaymentNoticeRepo.find(USER, YEAR)).toEqual({ userId: USER, taxYear: YEAR, noticeDate: '2025-02-14', amountsEur: [125000, 125000, 130000, 130000] })
  })
})

it('rounds income and used exemptions down, the exempt part of a pension up, and keeps tax cents', () => {
  expect(taxDocumentValue('rente', 'jahresbetrag', 1234550)).toEqual({ cent: 1234500 })
  expect(taxDocumentValue('rente', 'rentenfreibetrag', 32101)).toEqual({ cent: 32200 })
  expect(taxDocumentValue('kapital', 'kapitalertraege', 1234599)).toEqual({ cent: 1234500 })
  expect(taxDocumentValue('kapital', 'sparerPauschbetrag', 99999)).toEqual({ cent: 99900 })
  expect(taxDocumentValue('kapital', 'kapitalertragsteuer', 1234599)).toEqual({ cent: 1234599 })
})

it('retains the exact amount in the proposal and after confirmation', async () => {
  const { kit, parse } = setUp()
  const { drafts } = await parse('prepayment', PREPAYMENT.replace('1.250,00', '1.250,01'))
  expect(drafts).toHaveLength(5)
  expect(drafts[1]).toMatchObject({ field: 'amount1', newValue: 125001 })
  await kit.service.applyBatch(USER, YEAR, { drafts: drafts.map(({ actionId }) => ({ actionId })) })
  expect(await kit.prepaymentNoticeRepo.find(USER, YEAR)).toMatchObject({ amountsEur: [125001, 125000, 130000, 130000] })
})
