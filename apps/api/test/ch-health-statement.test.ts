// A Swiss health insurer's statement (ADR-0080): basic-insurance premiums per insured person become drafts
// for the right person or child; a second insurer adds up, the same statement again adds nothing.
import { describe, expect, it } from 'vitest'
import { AuditService } from '../src/audit/audit.service.js'
import { ChHealthStatementParseStrategy } from '../src/ch-certificate-scan/ch-health-statement.parse-strategy.js'
import { DocumentParseRegistry } from '../src/receipt/parse/document-parse.registry.js'
import { buildAdvisorTestKit } from './fakes/advisor-test-kit.js'
import { FakeAuditRepository } from './fakes/fake-audit.repository.js'

const USER = 'user-kv'
const YEAR = 2025

const perPerson = (name: string, premium: string) =>
  [
    'Helsana Versicherungen AG',
    'Auszug fur die Steuererklarung 2025',
    `${name}, 01.02.1990, Versicherten Nr. 100 000 ${name.length}`,
    'Versicherungszeitraum Versicherungspramien Betrag',
    `01.01.2025 - 30.06.2025 Pramie Grundversicherung (KVG) ${premium}`,
    `Total Versicherungspramien ${premium}`,
  ].join('\n')

const family = [
  'SWICA GESUNDHEITSORGANISATION',
  'ZUSAMMENSTELLUNG FÜR IHRE STEUERERKLÄRUNG 2025',
  ...[
    ['KEMAL MUSTER', '1001', "1'400.00"],
    ['ANNA MUSTER', '1002', "1'400.00"],
    ['LEA MUSTER', '1003', '300.00'],
  ].flatMap(([name, no, premium]) => [
    name!,
    `VERSICHERTEN-NR. ${no}`,
    'KOSTENZUSAMMENSTELLUNG FÜR 2025',
    `Prämien Grundversicherung/Prämienverbilligung   ${premium}   0.00   ${premium}`,
    `Prämientotal 2025   ${premium}`,
  ]),
].join('\n')

async function setUp(withRate = true) {
  const kit = buildAdvisorTestKit()
  await kit.profileRepo.upsert(USER, { firstName: 'Kemal', lastName: 'Muster', steuerId: null, steuernummer: null })
  await kit.linkService.set(USER, YEAR, { filingType: 'zusammen' })
  await kit.linkService.updatePersonB(USER, YEAR, { firstName: 'Anna', lastName: 'Muster' })
  const child = await kit.childRepo.create(USER, YEAR, { firstName: 'Lea', lastName: 'Muster', geburtsdatum: '2022-01-01' })
  if (withRate) await kit.chRepo.setExchangeRate(USER, YEAR, { month: '2025', rate: 1.05, mode: 'jahresdurchschnitt' })
  const strategy = new ChHealthStatementParseStrategy(new DocumentParseRegistry(), kit.staging, new AuditService(new FakeAuditRepository()), kit.linkService, kit.chRepo, kit.childRepo)
  return { kit, strategy, childId: child.id }
}

type Drafts = { field: string; newValue: string | number; person?: string; instance: string | null; screen: string; actionId: string }[]
const parse = async (strategy: ChHealthStatementParseStrategy, rawText: string) => {
  const res = (await strategy.parse(USER, { taxYear: YEAR, fileName: 'kk.pdf', rawText, textSource: 'pdf_text' } as never)) as unknown as {
    parsed: { summary: string }
    assistantMessage: { content: string; meta?: { actions?: Drafts } } | null
  }
  return res
}

describe('the health insurer’s statement', () => {
  it('drafts each partner’s premiums in CHF and the child’s in euros at the Lohnausweis rate', async () => {
    const { kit, strategy, childId } = await setUp()
    const res = await parse(strategy, family)
    const all = (await kit.advisorRepo.listForUserAndYear(USER, YEAR)).flatMap((m) => m.meta?.actions ?? [])
    expect(all.map((d) => [d.screen, d.field, d.newValue, d.person ?? 'A', d.instance])).toEqual([
      ['chLohnausweis', 'krankenkasseChf', 140000, 'A', null],
      ['kind', 'healthBasicEur', 31500, 'A', childId],
      // A Swiss insurer is foreign: the child's premium goes into Anlage Kind Kz 89 (ADR-0090).
      ['kind', 'healthInsuranceAbroad', 'true', 'A', childId],
      ['chLohnausweis', 'krankenkasseChf', 140000, 'B', null],
    ])
    expect(res.assistantMessage?.content).toContain('Grundversicherung')
  })

  it('keeps premiums from two insurers across both family years, including copies and a second holder', async () => {
    const { kit, strategy } = await setUp()
    await kit.linkService.set(USER, 2024, { filingType: 'zusammen' })
    await kit.linkService.updatePersonB(USER, 2024, { firstName: 'Anna', lastName: 'Muster' })
    await kit.childRepo.create(USER, 2024, { firstName: 'Lea', lastName: 'Muster', geburtsdatum: '2022-01-01' })
    await kit.chRepo.setExchangeRate(USER, 2024, { month: '2024', rate: 1.05, mode: 'jahresdurchschnitt' })
    for (const taxYear of [2024, 2025]) {
      const first = perPerson('Kemal Muster', '2000.15').replaceAll('2025', String(taxYear))
      const second = family.replaceAll('Prämien Grundversicherung/', '01.07.2025 - 31.12.2025 Prämien Grundversicherung/').replaceAll('2025', String(taxYear))
      const read = (rawText: string) => strategy.parse(USER, { taxYear, fileName: 'kvg.pdf', rawText, textSource: 'pdf_text' })
      const pending = async () => (await kit.advisorRepo.listForUserAndYear(USER, taxYear)).flatMap(m => m.meta?.actions ?? []).filter(a => a.status === 'pending')
      await read(first)
      await kit.service.applyBatch(USER, taxYear, { drafts: (await pending()).map(({ actionId }) => ({ actionId })) })
      await read(second)
      const batch = await pending()
      expect(batch.filter(a => a.field === 'krankenkasseChf').map(a => [a.person ?? 'A', a.newValue])).toEqual([['A', 340015], ['B', 140000]])
      expect(batch.find(a => a.field === 'healthBasicEur')?.newValue).toBe(31500)
      expect(batch.find(a => a.field === 'krankenkasseChf')?.label).toContain('01.07.' + taxYear)
      await kit.service.applyBatch(USER, taxYear, { drafts: batch.map(({ actionId }) => ({ actionId })) })
      await read(first)
      await read(second)
      expect(await pending()).toEqual([])
    }
    for (const year of [2024, 2025]) {
      expect((await kit.chRepo.findForUserAndYear(USER, year))?.krankenkasseChf).toBe(340015)
    }
  })

  it('retains the rappen when applying premiums from two documents', async () => {
    const { kit, strategy } = await setUp()
    await parse(strategy, perPerson('Kemal Muster', "2'000.10"))
    const pending = async () => (await kit.advisorRepo.listForUserAndYear(USER, YEAR)).flatMap(m => m.meta?.actions ?? [])
      .filter(d => d.status === 'pending' && d.field === 'krankenkasseChf' && !d.person)
    const first = await pending()
    expect(first[0]?.newValue).toBe(200010)
    await kit.service.applyBatch(USER, YEAR, { drafts: first.map(({ actionId }) => ({ actionId })) })
    await parse(strategy, family.replaceAll("1'400.00", "1'400.20"))
    expect((await pending())[0]?.newValue).toBe(340030)
  })

  it('adds a second insurer in the year to the first, and counts the same statement only once', async () => {
    const { kit, strategy } = await setUp()
    await parse(strategy, perPerson('Kemal Muster', "2'000.00"))
    const drafts = (await kit.advisorRepo.listForUserAndYear(USER, YEAR)).flatMap((m) => m.meta?.actions ?? [])
    await kit.service.applyBatch(USER, YEAR, { drafts: drafts.map((d) => ({ actionId: d.actionId })) })
    expect((await kit.chRepo.findForUserAndYear(USER, YEAR))?.krankenkasseChf).toBe(200000)

    const again = await parse(strategy, perPerson('Kemal Muster', "2'000.00"))
    expect(again.assistantMessage).toBeNull()
    expect(again.parsed.summary).toContain('schon gezählt')

    await parse(strategy, family)
    const latest = (await kit.advisorRepo.listForUserAndYear(USER, YEAR)).flatMap((m) => m.meta?.actions ?? []).filter((d) => d.status === 'pending')
    expect(latest.find((d) => d.field === 'krankenkasseChf' && !d.person)?.newValue).toBe(340000)
  })

  // Real-data run: a family statement did not assign the spouse; Person B had no name on record yet.
  it('assigns the one insured adult nobody matches to Person B while B has no name, and says so', async () => {
    const kit = buildAdvisorTestKit()
    await kit.profileRepo.upsert(USER, { firstName: 'Kemal', lastName: 'Muster', steuerId: null, steuernummer: null })
    await kit.linkService.set(USER, YEAR, { filingType: 'zusammen' })
    await kit.childRepo.create(USER, YEAR, { firstName: 'Lea', lastName: 'Muster', geburtsdatum: '2022-01-01' })
    await kit.chRepo.setExchangeRate(USER, YEAR, { month: '2025', rate: 1.05, mode: 'jahresdurchschnitt' })
    const strategy = new ChHealthStatementParseStrategy(new DocumentParseRegistry(), kit.staging, new AuditService(new FakeAuditRepository()), kit.linkService, kit.chRepo, kit.childRepo)
    const res = await parse(strategy, family)
    const drafts = (await kit.advisorRepo.listForUserAndYear(USER, YEAR)).flatMap((m) => m.meta?.actions ?? [])
    expect(drafts.find((d) => d.field === 'krankenkasseChf' && d.person === 'B')?.newValue).toBe(140000)
    expect(res.assistantMessage?.content).toContain('Person B zugeordnet')
    expect(res.assistantMessage?.content).not.toContain('niemandem im Haushalt zuordnen')
  })

  // Real-data run: a second insurer's card offered „ersetzen“ as an equal choice, which would delete the first
  // insurer's premium. A second insurer for another part of the year adds up; „ersetzen“ only for an overlap.
  describe('a second insurer in the same year', () => {
    const secondHalf = (premium: string, from = '01.07.2025', to = '31.12.2025') =>
      ['CSS Versicherung AG', 'Auszug fur die Steuererklarung 2025', 'Kemal Muster, 01.02.1990, Versicherten Nr. 200 000 1', 'Versicherungszeitraum Versicherungspramien Betrag', `${from} - ${to} Pramie Grundversicherung (KVG) ${premium}`, `Total Versicherungspramien ${premium}`].join('\n')
    const firstApplied = async () => {
      const { kit, strategy } = await setUp()
      await parse(strategy, perPerson('Kemal Muster', "2'000.00"))
      const drafts = (await kit.advisorRepo.listForUserAndYear(USER, YEAR)).flatMap((m) => m.meta?.actions ?? [])
      await kit.service.applyBatch(USER, YEAR, { drafts: drafts.map((d) => ({ actionId: d.actionId })) })
      return { kit, strategy }
    }
    const pendingPremiums = async (kit: Awaited<ReturnType<typeof setUp>>['kit']) =>
      (await kit.advisorRepo.listForUserAndYear(USER, YEAR)).flatMap((m) => m.meta?.actions ?? []).filter((d) => d.status === 'pending' && d.field === 'krankenkasseChf' && !d.person)

    it('adds a statement for the other half of the year, says why, and offers no „ersetzen“', async () => {
      const { kit, strategy } = await firstApplied()
      await parse(strategy, secondHalf("1'800.00"))
      const pending = await pendingPremiums(kit)
      expect(pending.map((d) => d.newValue)).toEqual([380000])
      expect(pending[0]!.reason).toContain('anderen Zeitraum')
    })

    it('sums equal premiums for separate half years and retains each coverage period exactly once', async () => {
      const { kit, strategy } = await firstApplied()
      await parse(strategy, secondHalf("2'000.00"))
      const pending = await pendingPremiums(kit)
      expect(pending.map(d => d.newValue)).toEqual([400000])
      expect(pending[0]!.label).toContain('01.07.2025')
      expect(pending[0]!.countedItems).toHaveLength(2)
      await parse(strategy, secondHalf("2'000.00"))
      expect((await pendingPremiums(kit)).map(d => d.newValue)).toEqual([400000])
    })

    it('still offers both ways when the periods overlap', async () => {
      const { kit, strategy } = await firstApplied()
      await parse(strategy, secondHalf("1'800.00", '01.03.2025', '31.12.2025'))
      expect((await pendingPremiums(kit)).map((d) => d.newValue).sort()).toEqual([180000, 380000])
    })

    it('still offers both ways when a statement names no period (N2: never added silently)', async () => {
      const { kit, strategy } = await firstApplied()
      await parse(strategy, secondHalf("1'800.00").replace('01.07.2025 - 31.12.2025 ', ''))
      expect((await pendingPremiums(kit)).map((d) => d.newValue).sort()).toEqual([180000, 380000])
    })
  })

  it('converts the child’s premiums at the official annual average while no rate is chosen, to be checked (ADR-0086)', async () => {
    const { kit, strategy } = await setUp(false)
    const res = await parse(strategy, family)
    const child = (await kit.advisorRepo.listForUserAndYear(USER, YEAR)).flatMap((m) => m.meta?.actions ?? []).find((d) => d.field === 'healthBasicEur')
    // 300 CHF at the 2025 annual average 1,065.
    expect(child).toMatchObject({ newValue: 32000, confidenceStatus: 'pruefen' })
    expect(res.assistantMessage?.content).toContain('amtlichen Jahresdurchschnitt')
  })

  it('counts the self-borne costs into the Krankheitskosten once, in euros at the Lohnausweis rate (escalation case)', async () => {
    const { kit, strategy } = await setUp()
    const withOwn = family.replace("KOSTENZUSAMMENSTELLUNG FÜR 2025\nPrämien Grundversicherung/Prämienverbilligung   1'400.00   0.00   1'400.00\nPrämientotal 2025   1'400.00", "KOSTENZUSAMMENSTELLUNG FÜR 2025\nPrämien Grundversicherung/Prämienverbilligung   1'400.00   0.00   1'400.00\nTotal Ihres Kostenanteils für 2025   300.00\nPrämientotal 2025   1'400.00")
    expect(withOwn).not.toBe(family)
    const res = await parse(strategy, withOwn)
    const drafts = (await kit.advisorRepo.listForUserAndYear(USER, YEAR)).flatMap((m) => m.meta?.actions ?? [])
    // 300 CHF at 1,05.
    expect(drafts.filter((d) => d.screen === 'interview').map((d) => [d.field, d.newValue])).toEqual([
      ['gesundheit-gate', 'Ja'],
      ['gesundheit-betrag', 31500],
    ])
    expect(res.assistantMessage?.content).toContain('zu euren Krankheitskosten gerechnet')
    await kit.service.applyBatch(USER, YEAR, { drafts: drafts.map((d) => ({ actionId: d.actionId })) })

    await parse(strategy, withOwn)
    const pending = (await kit.advisorRepo.listForUserAndYear(USER, YEAR)).flatMap((m) => m.meta?.actions ?? []).filter((d) => d.status === 'pending')
    expect(pending.filter((d) => d.field === 'gesundheit-betrag')).toEqual([])
  })

  it('names the children’s converted premiums once, not once per child', async () => {
    const { kit, strategy } = await setUp(false)
    await kit.childRepo.create(USER, YEAR, { firstName: 'Ben', lastName: 'Muster', geburtsdatum: '2023-01-01' })
    const twoKids = family.replace('LEA MUSTER', 'LEA MUSTER').concat("\nBEN MUSTER\nVERSICHERTEN-NR. 1004\nKOSTENZUSAMMENSTELLUNG FÜR 2025\nPrämien Grundversicherung/Prämienverbilligung   300.00   0.00   300.00\nPrämientotal 2025   300.00")
    const res = await parse(strategy, twoKids)
    expect(res.assistantMessage?.content.match(/amtlichen Jahresdurchschnitt/g)).toHaveLength(1)
    expect(res.assistantMessage?.content).toContain('Die Prämien der Kinder')
  })

  it('adds a dentist’s invoice to the self-borne costs still waiting, without asking: another receipt (ADR-0092 §6)', async () => {
    const { kit, strategy } = await setUp()
    const withOwn = family.replace("Prämientotal 2025   1'400.00", "Total Ihres Kostenanteils für 2025   300.00\nPrämientotal 2025   1'400.00")
    await parse(strategy, withOwn)
    const invoice = await kit.service.stageReceiptProposal(USER, YEAR, {
      screen: 'interview',
      field: 'gesundheit-betrag',
      newValue: '1700',
      companionFields: { 'gesundheit-gate': 'Ja' },
      label: 'Krankheitskosten (Summe im Jahr)',
      reason: 'Zahnarztrechnung.',
      sourceId: 'estg-33',
      summaryText: 'Zahnarztrechnung gelesen.',
      receiptId: null,
      countedItems: [{ ref: '0invoice', amountKey: '0invoice' }],
      engine: { mode: 'deterministic_fallback', provider: 'deterministic' },
    })
    // 300 CHF at 1,05 = 315 € waiting, plus 1.700 € for the invoice: a sum of receipts adds up.
    expect(invoice.action).toMatchObject({ field: 'gesundheit-betrag', newValue: 201500 })
    expect(invoice.action.combination).toBeUndefined()
    const counted = await kit.service.countedReceiptItems(USER, YEAR, { screen: 'interview', field: 'gesundheit-betrag' })
    expect(counted.map((c) => c.ref)).toContain('0invoice')
    expect(counted.length).toBeGreaterThan(1)
  })

  it('applies the invoice after the statement’s drafts were taken over, though both open „Krankheitskosten: Ja“', async () => {
    const { kit, strategy } = await setUp()
    const withOwn = family.replace("Prämientotal 2025   1'400.00", "Total Ihres Kostenanteils für 2025   300.00\nPrämientotal 2025   1'400.00")
    await parse(strategy, withOwn)
    const invoice = await kit.service.stageReceiptProposal(USER, YEAR, {
      screen: 'interview',
      field: 'gesundheit-betrag',
      newValue: '1700',
      companionFields: { 'gesundheit-gate': 'Ja' },
      label: 'Krankheitskosten (Summe im Jahr)',
      reason: 'Zahnarztrechnung.',
      sourceId: 'estg-33',
      summaryText: 'Zahnarztrechnung gelesen.',
      receiptId: null,
      engine: { mode: 'deterministic_fallback', provider: 'deterministic' },
    })
    // The invoice's two ways („zusätzlich“ / „ersetzen“, ADR-0092) wait apart from the statement's drafts.
    const statementDrafts = (await kit.advisorRepo.listForUserAndYear(USER, YEAR)).flatMap((m) => m.meta?.actions ?? []).filter((d) => d.status === 'pending' && d.combination === undefined)
    await kit.service.applyBatch(USER, YEAR, { drafts: statementDrafts.map((d) => ({ actionId: d.actionId })) })
    await kit.service.applyAction(USER, YEAR, invoice.action.actionId)
    const answers = Object.fromEntries((await kit.interviewRepo.findAllForUserAndYear(USER, YEAR)).map((a) => [a.questionId, a.value]))
    expect(answers).toMatchObject({ 'gesundheit-gate': 'Ja', 'gesundheit-betrag': 201500 })
  })

  describe('a statement the app could not match by name (real-data run: „Nichts erkannt“ beside the amount it had read)', () => {
    const forHolder = (strategy: ChHealthStatementParseStrategy, rawText: string, holder: string) =>
      strategy.parse(USER, { taxYear: YEAR, fileName: 'kk.pdf', rawText, textSource: 'pdf_text', holder } as never) as unknown as Promise<{ parsed: { summary: string }; stagedAction: { field: string; newValue: string; person?: string } | null }>

    it('takes a one-person statement for the person the user assigned it to', async () => {
      const { kit, strategy } = await setUp()
      // Person B is on record with the first name only: the full name on the statement fits nobody.
      await kit.linkService.updatePersonB(USER, YEAR, { firstName: 'Anna', lastName: '' })
      const res = await forHolder(strategy, perPerson('Anna-Lena Beispiel', "2'115.00"), 'B')
      expect(res.stagedAction).toMatchObject({ field: 'krankenkasseChf', newValue: 211500, person: 'B' })
    })

    it('matches a member known by the first name only when nobody else fits', async () => {
      const { kit, strategy } = await setUp()
      await kit.linkService.updatePersonB(USER, YEAR, { firstName: 'Anna', lastName: '' })
      await parse(strategy, family)
      const all = (await kit.advisorRepo.listForUserAndYear(USER, YEAR)).flatMap((m) => m.meta?.actions ?? [])
      expect(all.filter((d) => d.field === 'krankenkasseChf').map((d) => [d.newValue, d.person ?? 'A'])).toEqual([[140000, 'A'], [140000, 'B']])
    })

    it('says why nothing was prepared instead of staying silent', async () => {
      const { strategy } = await setUp()
      const res = await forHolder(strategy, family.replaceAll('ANNA MUSTER', 'ERIKA FREMD'), 'B')
      expect(res.stagedAction).toBeNull()
      expect(res.parsed.summary).toContain('niemandem im Haushalt zuordnen')
    })
  })
})
