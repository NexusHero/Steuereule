// The Swiss salary certificate read from an upload: every Ziffer as a draft for the right person,
// the form's sums as the check, the head (name, AHV number) never sent to a model.
import { CallbackManagerForLLMRun } from '@langchain/core/callbacks/manager'
import { BaseChatModel } from '@langchain/core/language_models/chat_models'
import { AIMessage, type BaseMessage } from '@langchain/core/messages'
import type { ChatResult } from '@langchain/core/outputs'
import { describe, expect, it } from 'vitest'
import { AuditService } from '../src/audit/audit.service.js'
import { ChCertificateScanParseStrategy } from '../src/ch-certificate-scan/ch-certificate-scan.parse-strategy.js'
import { DEFAULT_AI_TURN_LIMITS, type AiRuntimeConfigService } from '../src/llm/ai-runtime-config.service.js'
import { DocumentParseRegistry } from '../src/receipt/parse/document-parse.registry.js'
import { looksLikeChSalaryCertificate } from '../src/receipt/receipt-parse.service.js'
import { buildAdvisorTestKit } from './fakes/advisor-test-kit.js'
import { FakeAuditRepository } from './fakes/fake-audit.repository.js'
import { singleShotFromChatModel } from '../src/llm/langchain-single-shot.adapter.js'
import { noSingleShotModel } from '../src/llm/single-shot-model.js'

const USER = 'user-a'
const YEAR = 2025

class RecordingModel extends BaseChatModel {
  readonly seen: string[] = []
  constructor(private readonly answer: string) {
    super({})
  }
  _llmType(): string {
    return 'recording-test'
  }
  async _generate(messages: BaseMessage[], _o: this['ParsedCallOptions'], _r?: CallbackManagerForLLMRun): Promise<ChatResult> {
    this.seen.push(messages.map((m) => String(m.content)).join('\n'))
    return { generations: [{ text: this.answer, message: new AIMessage(this.answer) }] }
  }
}

const runtime = (enabled: boolean): AiRuntimeConfigService => ({
  resolveLimits: async () => DEFAULT_AI_TURN_LIMITS,
  isKillSwitchActive: async () => !enabled,
  resolveSlot: async (slot) => ({ slot, enabled, provider: enabled ? 'google-genai' : 'deterministic', model: 'test-model', apiKey: enabled ? 'test-only-key' : null }),
})

/** An invented certificate in the layout of the official form. */
function certificate(holder: string, quellensteuer = '4.321'): string {
  return [
    'A     X          Lohnausweis - Certificat de salaire - Certificato di salario',
    '      756.1234.5678.97                                 01.02.1990',
    `D     ${YEAR}                          E      01.01.${YEAR}                 31.12.${YEAR}                              G        X       Repas à la cantine`,
    'H',
    '          - PERSÖNLICH -',
    `          ${holder}`,
    '          Beispielweg 3',
    ' 1. Lohn soweit nicht unter Ziffer 2-7 aufzuführen                                       100.000',
    ' 8 Bruttolohn total / Rente - Salaire brut total / Rente                       =                  100.000',
    ' 9. Beiträge AHV/IV/EO/ALV/NBUV - Cotisations AVS/AI/APG/AC/AANP              -                      6.900',
    '10 Berufliche Vorsorge        2. Säule 10.1 Ordentliche Beiträge               -                      6.000',
    '11. Nettolohn / Rente - Salaire net / Rente                                    =                   87.100',
    `12. Quellensteuerabzug - Retenue de l'impôt à la source                                          ${quellensteuer}`,
    '15. Bemerkungen',
  ].join('\n')
}

async function setUp(options: { spouse?: boolean; model?: RecordingModel } = {}) {
  const kit = buildAdvisorTestKit()
  await kit.profileRepo.upsert(USER, { firstName: 'Kemal', lastName: 'Muster', steuerId: null, steuernummer: null })
  if (options.spouse) {
    await kit.linkService.set(USER, YEAR, { filingType: 'zusammen' })
    await kit.linkService.updatePersonB(USER, YEAR, { firstName: 'Jürgen', lastName: 'Muster' })
  }
  const registry = new DocumentParseRegistry()
  const strategy = new ChCertificateScanParseStrategy(
    registry,
    runtime(options.model !== undefined),
    kit.staging,
    new AuditService(new FakeAuditRepository()),
    kit.linkService,
    options.model ? () => singleShotFromChatModel(options.model!) : noSingleShotModel,
  )
  return { kit, strategy }
}

const parse = (strategy: ChCertificateScanParseStrategy, rawText: string, extra: Record<string, unknown> = {}) =>
  strategy.parse(USER, { taxYear: YEAR, fileName: 'lohnausweis.pdf', rawText, textSource: 'pdf_text', ...extra } as never)

describe('the Swiss salary certificate from an upload', () => {
  it('stages signed line 7 for review and stores the original negative rappen only on acceptance', async () => {
    const { kit, strategy } = await setUp()
    const text = certificate('Muster Kemal')
      .replace(' 8 Bruttolohn', ' 7. Andere Leistungen      -118.40\n 8 Bruttolohn')
      .replace('100.000\n 9.', "99'881.60\n 9.")
      .replace('87.100', "86'981.60")
    const res = await parse(strategy, text)
    expect(res.chLohnausweis?.checks).toEqual({ gross: 'ok', net: 'ok' })
    const signed = res.assistantMessage?.meta?.actions?.find((a) => a.field === 'andere-leistungen')
    expect(signed).toMatchObject({ confidenceStatus: 'pruefen', newValue: '-118.4' })
    expect(res.assistantMessage?.content).toContain('Vorzeichen')
    expect(await kit.chRepo.findForUserAndYear(USER, YEAR)).toBeNull()
    await kit.service.applyBatch(USER, YEAR, { drafts: [{ actionId: signed!.actionId }] })
    expect((await kit.chRepo.findForUserAndYear(USER, YEAR))?.fields['andere-leistungen']).toBe(-11840)
  })

  it('calls out a possible swap of lines 9 and 11 even though both totals balance', async () => {
    const { strategy } = await setUp()
    const text = certificate('Muster Kemal').replace('6.900', '87.100').replace('87.100\n12.', '6.900\n12.')
    const res = await parse(strategy, text)
    expect(res.chLohnausweis?.checks).toEqual({ gross: 'ok', net: 'ok' })
    expect(res.assistantMessage?.content).toContain('Ziffern 9 und 11')
    expect(res.assistantMessage?.content).not.toContain('Beide Summen')
    expect(res.assistantMessage?.meta?.actions?.filter((a) => a.confidenceStatus === 'pruefen').map((a) => a.field)).toEqual(['ahv-beitraege', 'nettolohn'])
  })

  it('warns about a negative amount outside line 7 and withholds it from the drafts', async () => {
    const { strategy } = await setUp()
    const res = await parse(strategy, certificate('Muster Kemal').replace(' 8 Bruttolohn', ' 3. Unregelmässige Leistungen      -118.40\n 8 Bruttolohn'))
    expect(res.chLohnausweis?.fields).toContainEqual(expect.objectContaining({ field: 'unregelmaessige-leistungen', value: -118.4, status: 'pruefen' }))
    expect(res.assistantMessage?.meta?.actions?.some((a) => a.field === 'unregelmaessige-leistungen')).toBe(false)
    expect(res.assistantMessage?.content).toContain('ausgelassen. Ziffer 3')
  })

  it('drafts every Ziffer for the user and writes nothing before they apply', async () => {
    const { kit, strategy } = await setUp()
    const res = await parse(strategy, certificate('Muster Kemal'))
    expect(res.chLohnausweis).toMatchObject({ person: 'A', personUnclear: false, checks: { gross: 'ok', net: 'ok' }, canteen: true, missing: [] })
    const drafts = res.assistantMessage?.meta?.actions ?? []
    expect(drafts.map((d) => [d.field, d.newValue])).toEqual([
      ['lohn', '100000'],
      ['bruttolohn-total', '100000'],
      ['ahv-beitraege', '6900'],
      ['berufliche-vorsorge', '6000'],
      ['nettolohn', '87100'],
      ['quellensteuer', '4321'],
    ])
    expect(drafts.every((d) => d.screen === 'chLohnausweis' && d.person === undefined)).toBe(true)
    expect(await kit.chRepo.findForUserAndYear(USER, YEAR)).toBeNull()
    expect(res.assistantMessage?.content).not.toContain('Kemal')
  })

  it('drafts the family allowances the remarks name for the Anlage N-Gre, into B’s mask for B (ADR-0088)', async () => {
    const { kit, strategy } = await setUp({ spouse: true })
    const withAllowances = certificate('Muster Jürgen').replace('15. Bemerkungen', "15. Bemerkungen   Kinderzulagen CHF 2'580, im Lohn enthalten")
    await parse(strategy, withAllowances)
    const drafts = (await kit.advisorRepo.listForUserAndYear(USER, YEAR)).flatMap((m) => m.meta?.actions ?? [])
    expect(drafts.find((d) => d.field === 'familienzulagenChf')).toMatchObject({ newValue: 258000, person: 'B' })
    await kit.service.applyBatch(USER, YEAR, { drafts: drafts.map((d) => ({ actionId: d.actionId })) })
    const spouse = await kit.linkService.dataUser(USER, YEAR, 'B')
    expect((await kit.chRepo.findForUserAndYear(spouse, YEAR))?.nGre.familienzulagenChf).toBe(258000)
  })

  // Real-data run: the employer's premiums in the remarks were not read; they are wage (N-Gre Zeilen 18/19).
  it('drafts the premiums the employer took over, as the remarks name them', async () => {
    const { strategy } = await setUp()
    const remarks = certificate('Muster Kemal').replace('15. Bemerkungen', '15. Bemerkungen   Krankentaggeld 6.382,35 vom Arbeitgeber übernommen; NBU 608,40 vom Arbeitgeber übernommen')
    const res = await parse(strategy, remarks.replace('; NBU', '\nNBU'))
    const drafts = res.assistantMessage?.meta?.actions ?? []
    const value = (field: string) => drafts.find((d) => d.field === field)?.newValue
    expect([value('krankentaggeldArbeitgeberProzent'), value('krankentaggeldArbeitgeberChf'), value('nbuvArbeitgeberProzent'), value('nbuvArbeitgeberChf')]).toEqual(['100', '6382.35', '100', '608.4'])
    // Read from a remark: to be checked, never taken over as read.
    expect(drafts.find((d) => d.field === 'krankentaggeldArbeitgeberChf')?.confidenceStatus).toBe('pruefen')
    // Not a paid-out daily benefit: no two paths for it.
    expect(res.assistantMessage?.meta?.twoPaths).toBeUndefined()
  })

  it('puts the spouse’s certificate into Person B’s mask, by the name on it', async () => {
    const { kit, strategy } = await setUp({ spouse: true })
    const res = await parse(strategy, certificate('Muster Juergen'))
    expect(res.chLohnausweis?.person).toBe('B')
    const drafts = res.assistantMessage?.meta?.actions ?? []
    expect(drafts.every((d) => d.person === 'B')).toBe(true)
    await kit.service.applyBatch(USER, YEAR, { drafts: drafts.map((d) => ({ actionId: d.actionId })) })
    const spouse = await kit.linkService.dataUser(USER, YEAR, 'B')
    expect((await kit.chRepo.findForUserAndYear(spouse, YEAR))?.fields['bruttolohn-total']).toBe(10000000)
    expect(await kit.chRepo.findForUserAndYear(USER, YEAR)).toBeNull()
  })

  it('asks whose certificate it is when the name fits neither, and stages nothing', async () => {
    const { strategy } = await setUp({ spouse: true })
    const res = await parse(strategy, certificate('Someone Else'))
    expect(res.chLohnausweis).toMatchObject({ person: null, personUnclear: true, stagedActionIds: [] })
    expect(res.assistantMessage).toBeNull()
    const chosen = await parse(strategy, certificate('Someone Else'), { person: 'B' })
    expect(chosen.chLohnausweis?.person).toBe('B')
    expect(chosen.chLohnausweis?.stagedActionIds.length).toBeGreaterThan(0)
  })

  it('never offers a scan’s figures as read', async () => {
    const { strategy } = await setUp()
    const res = await parse(strategy, certificate('Muster Kemal'), { textSource: 'ocr' })
    expect(res.chLohnausweis?.fields.every((f) => f.status === 'pruefen' && f.reason === 'ocr_source')).toBe(true)
  })

  // ADR-0097 §5, one year rule: a certificate of another year is no longer refused; its drafts go to its own
  // year and the response says so. There is no legal reason to block: the values belong to that year's return.
  it('stages a certificate of another tax year in its own year and reports it', async () => {
    const { kit, strategy } = await setUp()
    const res = await strategy.parse(USER, { taxYear: 2024, fileName: 'x.pdf', rawText: certificate('Muster Kemal'), textSource: 'pdf_text' } as never)
    expect(res.chLohnausweis).toMatchObject({ yearConflict: { documentYear: YEAR, activeYear: 2024 } })
    expect(res.chLohnausweis?.stagedActionIds.length).toBeGreaterThan(0)
    expect(res.draftsTaxYear).toBe(YEAR)
    expect(await kit.advisorRepo.listForUserAndYear(USER, 2024)).toHaveLength(0)
    expect((await kit.advisorRepo.listForUserAndYear(USER, YEAR)).length).toBeGreaterThan(0)
  })

  it('passes a negative model suggestion through for review only when line 7 contains its signed amount', async () => {
    const model = new RecordingModel(JSON.stringify({ quellensteuer: 4321, 'andere-leistungen': -118.4 }))
    const { strategy } = await setUp({ model })
    const text = certificate('Muster Kemal', 'vier 4321 x')
      .replace(' 8 Bruttolohn', ' 7. Andere Leistungen      −118.40 x\n 8 Bruttolohn')
    const result = await parse(strategy, text)
    expect(result.chLohnausweis?.fields.find(f => f.field === 'andere-leistungen')).toMatchObject({ value: -118.4, status: 'pruefen', reason: 'llm_suggested' })
    expect(result.assistantMessage?.meta?.actions?.find(a => a.field === 'andere-leistungen')).toMatchObject({ confidenceStatus: 'pruefen', newValue: '-118.4' })
    const other = await parse(strategy, text.replace(' 7. Andere Leistungen', ' 3. Unregelmässige Leistungen'))
    expect(other.chLohnausweis?.fields.some(f => f.field === 'andere-leistungen')).toBe(false)
  })

  it('lets a model fill a Ziffer the rule could not read, shown only the Ziffer rows', async () => {
    const model = new RecordingModel(JSON.stringify({ quellensteuer: 4321, lohn: 5 }))
    const { strategy } = await setUp({ model })
    const res = await parse(strategy, certificate('Muster Kemal', 'vier 4321 x'))
    expect(model.seen).toHaveLength(1)
    for (const secret of ['Kemal', 'Muster', '756.1234', '01.02.1990', 'Beispielweg']) expect(model.seen[0]).not.toContain(secret)
    const qst = res.chLohnausweis?.fields.find((f) => f.field === 'quellensteuer')
    expect(qst).toMatchObject({ value: 4321, status: 'pruefen', reason: 'llm_suggested' })
    expect(res.chLohnausweis?.fields.find((f) => f.field === 'lohn')?.value).toBe(100000)
  })
})

describe('looksLikeChSalaryCertificate', () => {
  it('knows the form by its titles, not by a mention', () => {
    expect(looksLikeChSalaryCertificate(certificate('Muster Kemal'))).toBe(true)
    expect(looksLikeChSalaryCertificate('Rechnung: Kopie Lohnausweis angefordert, 20 CHF')).toBe(false)
  })
})

describe('a paid-out daily benefit named in the remarks (ADR-0093, real-data run)', () => {
  const withRemark = (remark: string) => `${certificate('Muster Kemal')}\n    ${remark}`

  it('asks for evidence of individual entitlement without proposing an unconfirmed deduction', async () => {
    const { kit, strategy } = await setUp()
    const res = await parse(strategy, withRemark("KK-Taggeld Verrechnung: 12'345 CHF"))
    expect(res.chLohnausweis?.dailyBenefit).toEqual({ kind: 'sickness', amountChf: 12345 })
    const meta = res.assistantMessage?.meta
    expect(meta?.twoPaths).toBeUndefined()
    expect(res.assistantMessage?.content).toContain('Anspruch')
    expect((meta?.actions ?? []).some((d) => d.field === 'steuerfreiesKrankentaggeldChf')).toBe(false)
    expect(res.assistantMessage?.content).toMatch(/12\.345(?:,00)?\sCHF/)
    expect(res.assistantMessage?.content).toContain('Ziffer 8')
    // Nothing is written from a remark alone.
    expect(await kit.chRepo.findForUserAndYear(USER, YEAR)).toBeNull()
  })

  it('requests proof even when Ziffer 9 fits the wage without the benefit', async () => {
    const { strategy } = await setUp()
    // 100.000 − 20.000 benefit = 80.000 AHV wage → 5.120 CHF (5,3 % + 1,1 %): the benefit is not AHV wage.
    const text = withRemark("KK-Taggeld Verrechnung: 20'000 CHF").replace(/6\.900$/m, '5.120')
    const res = await parse(strategy, text)
    const paths = res.assistantMessage?.meta?.twoPaths
    expect(paths).toBeUndefined()
    expect(res.assistantMessage?.content).not.toContain('Empfehlung')
    expect(res.assistantMessage?.content).toContain('Anspruch')
  })

  it('recommends nothing when Ziffer 9 cannot tell the source apart', async () => {
    const { strategy } = await setUp()
    const res = await parse(strategy, withRemark("KK-Taggeld Verrechnung: 12'345 CHF"))
    expect(res.assistantMessage?.meta?.twoPaths).toBeUndefined()
    expect(res.assistantMessage?.content).not.toContain('Empfehlung')
  })

  it('asks with the kind only when the remark names no amount', async () => {
    const { strategy } = await setUp()
    const res = await parse(strategy, withRemark('Krankentaggeld im Lohn verrechnet'))
    expect(res.chLohnausweis?.dailyBenefit).toEqual({ kind: 'sickness', amountChf: null })
    expect(res.assistantMessage?.meta?.twoPaths).toBeUndefined()
    expect(res.assistantMessage?.content).toContain('Krankentaggeld')
    expect(res.assistantMessage?.content).toContain('Betrag')
  })

  it('carries an accident benefit with its amount and proposes it as two paths on its own field, never on the sickness field', async () => {
    const { kit, strategy } = await setUp()
    const res = await parse(strategy, withRemark("Unfalltaggeld SUVA 2'250.00"))
    expect(res.chLohnausweis?.dailyBenefit).toEqual({ kind: 'accident', amountChf: 2250 })
    const meta = res.assistantMessage?.meta
    expect(meta?.twoPaths).toMatchObject({
      safePath: { screen: 'chLohnausweis', field: 'steuerfreiesUnfalltaggeldChf', newValue: '0', status: 'pending' },
      maxPath: { screen: 'chLohnausweis', field: 'steuerfreiesUnfalltaggeldChf', newValue: '2250', status: 'pending' },
    })
    expect(meta!.twoPaths!.safePath.alternativeGroup).toBe(meta!.twoPaths!.maxPath.alternativeGroup)
    expect(meta!.twoPaths!.title).toContain('Unfalltaggeld')
    // The path that deducts it says what the sickness benefit does not have: the higher tax rate.
    expect(meta!.twoPaths!.maxPath.reason).toContain('Progressionsvorbehalt')
    expect((meta?.actions ?? []).some((d) => d.field === 'steuerfreiesKrankentaggeldChf' || d.field === 'steuerfreiesUnfalltaggeldChf')).toBe(false)
    expect(res.assistantMessage?.content).toContain('Unfalltaggeld')
    expect(res.assistantMessage?.content).toMatch(/2\.250(?:,00)?\sCHF/)
    expect(res.assistantMessage?.content).toContain('anders')
    expect(await kit.chRepo.findForUserAndYear(USER, YEAR)).toBeNull()
  })

  it('asks for the amount of an accident benefit a remark names without one, and proposes nothing', async () => {
    const { strategy } = await setUp()
    const res = await parse(strategy, withRemark('Unfalltaggeld SUVA im Lohn verrechnet'))
    expect(res.chLohnausweis?.dailyBenefit).toEqual({ kind: 'accident', amountChf: null })
    expect(res.assistantMessage?.meta?.twoPaths).toBeUndefined()
    expect(res.assistantMessage?.content).toContain('Unfalltaggeld')
    expect(res.assistantMessage?.content).toContain('Betrag')
  })

  it('also asks on B’s certificate without suggesting the deduction', async () => {
    const { strategy } = await setUp({ spouse: true })
    const res = await parse(strategy, `${certificate('Muster Jürgen')}\n    Taggeld Krankheit 3'100`)
    expect(res.assistantMessage?.meta?.twoPaths).toBeUndefined()
    expect(res.assistantMessage?.content).toContain('Anspruch')
    expect(res.chLohnausweis?.dailyBenefit).toEqual({ kind: 'sickness', amountChf: 3100 })
  })

  it('carries nothing for a certificate without such a remark', async () => {
    const { strategy } = await setUp()
    const res = await parse(strategy, certificate('Muster Kemal'))
    expect(res.chLohnausweis?.dailyBenefit).toBeNull()
    expect(res.assistantMessage?.meta?.twoPaths).toBeUndefined()
  })
})

