import { asCents, asRappen } from '@steuereule/core'
// Fast, no-DB unit tier (ADR-0004): BestaetigungService against the fake repositories. The
// real-Postgres proofs live in test/acceptance/req-032-herkunft-bestaetigung.test.ts.
import { beforeEach, describe, expect, it } from 'vitest'
import { ForbiddenError } from '../src/common/domain-error.js'
import { ConfirmationService } from '../src/confirmation/confirmation.service.js'
import { fieldAccessFrom } from '../src/confirmation/field-access.js'
import { FakeAssessmentRepository } from './fakes/fake-assessment.repository.js'
import { FakeAuditRepository } from './fakes/fake-audit.repository.js'
import { FakeCapitalRepository } from './fakes/fake-capital.repository.js'
import { FakeCommuteRepository } from './fakes/fake-commute.repository.js'
import { FakeMarkingRepository } from './fakes/fake-marking.repository.js'
import { FakeLstbRepository } from './fakes/fake-lstb.repository.js'
import { FakePensionRepository } from './fakes/fake-pension.repository.js'
import { FakeRentalRepository } from './fakes/fake-rental.repository.js'
import { FakeProfileRepository } from './fakes/fake-profile.repository.js'
import { FakeMasterDataRepository } from './fakes/fake-master-data.repository.js'
import { FakeLinkRepository } from './fakes/fake-link.repository.js'
import { FakeInterviewAnswerRepository } from './fakes/fake-interview-answer.repository.js'
import { FakeChSalaryCertificateRepository } from './fakes/fake-ch-salary-certificate.repository.js'
import { FakeChildRepository } from './fakes/fake-child.repository.js'
import { AuditService } from '../src/audit/audit.service.js'
import { AssistantTaskService } from '../src/assistant-task/assistant-task.service.js'
import { FakeAssistantTaskRepository } from './fakes/fake-assistant-task.repository.js'
import { RollingBackTransactionRunner } from './fakes/rolling-back-transaction-runner.js'
import { confirmAsShown } from './support/confirm-as-shown.js'

const USER = 'user-1'
const YEAR = 2025
const CLAUDE = { kind: 'assistent', name: 'Claude' } as const

describe('BestaetigungService', () => {
  let markings: FakeMarkingRepository
  let lstb: FakeLstbRepository
  let pension: FakePensionRepository
  let rental: FakeRentalRepository
  let profile: FakeProfileRepository
  let masterData: FakeMasterDataRepository
  let link: FakeLinkRepository
  let interview: FakeInterviewAnswerRepository
  let chSalary: FakeChSalaryCertificateRepository
  let child: FakeChildRepository
  let commute: FakeCommuteRepository
  let assessment: FakeAssessmentRepository
  let service: ConfirmationService

  beforeEach(() => {
    markings = new FakeMarkingRepository()
    lstb = new FakeLstbRepository()
    pension = new FakePensionRepository()
    rental = new FakeRentalRepository()
    profile = new FakeProfileRepository()
    masterData = new FakeMasterDataRepository()
    link = new FakeLinkRepository()
    interview = new FakeInterviewAnswerRepository()
    chSalary = new FakeChSalaryCertificateRepository()
    child = new FakeChildRepository()
    commute = new FakeCommuteRepository()
    assessment = new FakeAssessmentRepository()

    const access = fieldAccessFrom({
      lstb,
      pension,
      capital: new FakeCapitalRepository(),
      rental,
      profile,
      masterData,
      link,
      interview,
      chSalaryCertificate: chSalary,
      child,
      commute,
      assessment,
    })
    service = new ConfirmationService(markings, access, new AuditService(new FakeAuditRepository()))
  })

  it('reads several fields at once, an unknown field or a record not there yet as empty (ADR-0091, Nachtrag)', async () => {
    await lstb.setField(USER, YEAR, 'bruttoarbeitslohn', asCents(5000000))
    await interview.write({ userId: USER, taxYear: YEAR, questionId: 'ch-wohnsitz', value: 'Deutschland', openItems: 0 })
    const values = await service.readRawValues(USER, YEAR, ['lstb.bruttoarbeitslohn', 'lstb.lohnsteuer', 'interview.ch-wohnsitz', 'kind:missing.kinship', 'nope.field', 'chLohnausweis.nGreSonderfaelle'])
    expect(values).toEqual({ 'lstb.bruttoarbeitslohn': '50000', 'lstb.lohnsteuer': null, 'interview.ch-wohnsitz': 'Deutschland', 'kind:missing.kinship': null, 'nope.field': null, 'chLohnausweis.nGreSonderfaelle': null })
  })

  it('writes „keine Sonderfälle“ of the Anlage N-Gre as the mask does, and refuses anything but true or false', async () => {
    await service.writeConfirmedByAdvisor(USER, YEAR, 'chLohnausweis.nGreSonderfaelle', 'false')
    expect((await chSalary.findForUserAndYear(USER, YEAR))?.nGre.nGreSonderfaelle).toBe(false)
    expect(await service.readRawValue(USER, YEAR, 'chLohnausweis.nGreSonderfaelle')).toBe('false')
    await expect(service.writeConfirmedByAdvisor(USER, YEAR, 'chLohnausweis.nGreSonderfaelle', 'vielleicht')).rejects.toThrow()
  })

  it('a non-user write into an empty field writes the value and leaves it unconfirmed', async () => {
    expect(await service.write(USER, YEAR, 'lstb.bruttoarbeitslohn', '50000', CLAUDE)).toBe('geschrieben')
    expect((await lstb.findForUserAndYear(USER, YEAR))?.bruttoarbeitslohn).toBe(5000000)
    expect(await service.missing(USER, YEAR)).toEqual(['unbestaetigt.anlageN'])
  })

  it('keeps receipt links after confirmation without exposing a value or re-opening the annex', async () => {
    await service.write(USER,YEAR,'lstb.bruttoarbeitslohn','50000',{kind:'beleg',receiptId:'source'})
    const ref = {receiptId:'source',screen:'lstb',field:'bruttoarbeitslohn',instance:null}
    expect((await service.overview(USER,YEAR)).receiptLinks).toEqual([{...ref,confirmed:false}])
    await confirmAsShown(service,USER,YEAR,'anlageN')
    expect(await service.overview(USER,YEAR)).toMatchObject({annexes:[],receiptLinks:[{...ref,confirmed:true}]})
  })

  it('lists proposed replacements as pending receipt decisions even when the previous value was typed by hand',async()=>{
    await lstb.setField(USER, YEAR, 'bruttoarbeitslohn', asCents(475000))
    expect(await service.write(USER,YEAR,'lstb.bruttoarbeitslohn','4800',{...CLAUDE,receiptId:'new'})).toBe('vorschlag')
    expect((await service.overview(USER,YEAR)).receiptLinks).toEqual([{receiptId:'new',confirmed:false,screen:'lstb',field:'bruttoarbeitslohn',instance:null}])
  })

  it('der Nutzer gewinnt: a typed value stays, the new one becomes a proposal', async () => {
    await lstb.setField(USER, YEAR, 'bruttoarbeitslohn', asCents(475000))

    expect(await service.write(USER, YEAR, 'lstb.bruttoarbeitslohn', '4800', CLAUDE)).toBe('vorschlag')

    expect((await lstb.findForUserAndYear(USER, YEAR))?.bruttoarbeitslohn).toBe(475000)
    expect(await service.missing(USER, YEAR)).toEqual([])
    const overview = await service.overview(USER, YEAR)
    expect(overview.annexes).toEqual([
      {
        annex: 'anlageN',
        unconfirmed: 0,
        values: [
          {
            key: 'lstb.bruttoarbeitslohn',
            screen: 'lstb',
            instance: null,
            instanceLabel: null,
            field: 'bruttoarbeitslohn',
            value: 475000,
            provenance: { kind: 'nutzer' },
            confirmed: true,
            proposal: { value: 480000, provenance: { kind: 'assistent', name: 'Claude' } },
            version: expect.any(String),
          },
        ],
      },
    ])
  })

  it('reads, decides and writes a non-user value inside one transaction (MCP-16)', async () => {
    let inside = false
    const seen: boolean[] = []
    const runner = { rollsBack: true, isActive: () => inside, run: async <T>(work: () => Promise<T>) => { inside = true; try { return await work() } finally { inside = false } } }
    const recordingLstb = new Proxy(lstb, { get: (target, prop, receiver) => { const value = Reflect.get(target, prop, receiver); return typeof value === 'function' ? (...args: unknown[]) => { seen.push(inside); return (value as (...a: unknown[]) => unknown).apply(target, args) } : value } })
    const access = fieldAccessFrom({ lstb: recordingLstb, pension, capital: new FakeCapitalRepository(), rental })
    const transactional = new ConfirmationService(markings, access, new AuditService(new FakeAuditRepository()), undefined, undefined, runner)

    expect(await transactional.write(USER, YEAR, 'lstb.lohnsteuer', '700', CLAUDE)).toBe('geschrieben')

    expect(seen.length).toBeGreaterThanOrEqual(2)
    expect(seen.every(Boolean)).toBe(true)
  })

  describe('confirming binds to what the user saw (MCP-4)', () => {
    it('refuses when the assistant wrote another value after the screen was drawn, and confirms nothing', async () => {
      await service.write(USER, YEAR, 'lstb.lohnsteuer', '700', CLAUDE)
      const shown = (await service.overview(USER, YEAR)).annexes[0]!.values.map((v) => ({ key: v.key, version: v.version }))
      await service.write(USER, YEAR, 'lstb.lohnsteuer', '7000', CLAUDE)

      await expect(service.confirmAnnex(USER, YEAR, 'anlageN', shown)).rejects.toMatchObject({ code: 'CONFIRMATION_STALE' })
      expect(await service.missing(USER, YEAR)).toEqual(['unbestaetigt.anlageN'])
    })

    it('refuses when a value came in that the screen did not show', async () => {
      await service.write(USER, YEAR, 'lstb.lohnsteuer', '700', CLAUDE)
      const shown = (await service.overview(USER, YEAR)).annexes[0]!.values.map((v) => ({ key: v.key, version: v.version }))
      await service.write(USER, YEAR, 'lstb.bruttoarbeitslohn', '48000', CLAUDE)

      await expect(service.confirmAnnex(USER, YEAR, 'anlageN', shown)).rejects.toMatchObject({ code: 'CONFIRMATION_STALE' })
      expect(markings.all().every((m) => !m.confirmed)).toBe(true)
    })

    it('names the record a value belongs to: the child by first name', async () => {
      const created = await child.create(USER, YEAR, { firstName: 'Mia', lastName: 'Muster', geburtsdatum: '2018-04-01' })
      await service.write(USER, YEAR, `kind:${created!.id}.childcareEur`, '2400', CLAUDE)
      expect((await service.overview(USER, YEAR)).annexes[0]!.values[0]).toMatchObject({ instance: created!.id, instanceLabel: 'Mia' })
    })
  })

  it('confirming an Anlage lifts its block and only its block', async () => {
    await service.write(USER, YEAR, 'lstb.lohnsteuer', '700', CLAUDE)
    await service.write(USER, YEAR, 'rente.jahresbetrag', '12000', { kind: 'uebernahme', lastYear: 2024 })
    expect(await service.missing(USER, YEAR)).toEqual(['unbestaetigt.anlageN', 'unbestaetigt.anlageR'])

    await confirmAsShown(service, USER, YEAR, 'anlageR')

    expect(await service.missing(USER, YEAR)).toEqual(['unbestaetigt.anlageN'])
    expect((await service.overview(USER, YEAR)).annexes.map((a) => a.annex)).toEqual(['anlageN'])
  })

  it('accepting a proposal writes it into the mask as confirmed; discarding leaves the user value without a marker', async () => {
    await lstb.setField(USER, YEAR, 'bruttoarbeitslohn', asCents(475000))
    await lstb.setField(USER, YEAR, 'lohnsteuer', asCents(70000))
    await service.write(USER, YEAR, 'lstb.bruttoarbeitslohn', '4800', CLAUDE)
    await service.write(USER, YEAR, 'lstb.lohnsteuer', '720', CLAUDE)

    await service.decideProposal(USER, YEAR, 'lstb.bruttoarbeitslohn', 'annehmen')
    await service.decideProposal(USER, YEAR, 'lstb.lohnsteuer', 'verwerfen')

    expect(await lstb.findForUserAndYear(USER, YEAR)).toMatchObject({ bruttoarbeitslohn: 480000, lohnsteuer: 70000 })
    expect(markings.all()).toEqual([
      { userId: USER, taxYear: YEAR, key: 'lstb.bruttoarbeitslohn', provenance: CLAUDE, confirmed: true, proposal: null },
    ])
    expect(await service.missing(USER, YEAR)).toEqual([])
  })

  describe('Person B recorded by the user (ADR-0054, ADR-0052 amendment 2)', () => {
    const SHADOW_B = 'shadow-b'
    const spouse = (recordable: boolean) => ({ spouseForAdvisor: async () => ({ spouseUserId: SHADOW_B, recordable, firstName: null, lastName: null }) })
    const withSpouse = (recordable: boolean) =>
      new ConfirmationService(markings, fieldAccessFrom({ lstb, pension, capital: new FakeCapitalRepository(), rental, profile, masterData, link, interview, chSalaryCertificate: chSalary, child, commute, assessment }), new AuditService(new FakeAuditRepository()), spouse(recordable) as never)

    it('the overview shows the values the assistant wrote for Person B, marked as hers', async () => {
      const svc = withSpouse(true)
      await svc.write(SHADOW_B, YEAR, 'chLohnausweis.krankenkasseChf', '3593', CLAUDE)
      const overview = await svc.overview(USER, YEAR)
      expect(overview.annexes).toHaveLength(1)
      expect(overview.annexes[0]!.unconfirmed).toBe(1)
      expect(overview.annexes[0]!.values[0]).toMatchObject({ key: 'chLohnausweis.krankenkasseChf', person: 'B', value: 359300 })
    })

    it('confirming an Anlage confirms Person B’s values in it too, so her block lifts', async () => {
      const svc = withSpouse(true)
      await svc.write(SHADOW_B, YEAR, 'chLohnausweis.krankenkasseChf', '3593', CLAUDE)
      const [annex] = (await svc.overview(USER, YEAR)).annexes
      await confirmAsShown(svc, USER, YEAR, annex!.annex)
      expect(await svc.missing(SHADOW_B, YEAR)).toEqual([])
      expect((await svc.overview(USER, YEAR)).annexes).toEqual([])
    })

    it('decides a proposal on Person B’s field in her data', async () => {
      const svc = withSpouse(true)
      await lstb.setField(SHADOW_B, YEAR, 'lohnsteuer', asCents(70000))
      await svc.write(SHADOW_B, YEAR, 'lstb.lohnsteuer', '720', CLAUDE)
      await svc.decideProposal(USER, YEAR, 'lstb.lohnsteuer', 'annehmen', 'B')
      expect((await lstb.findForUserAndYear(SHADOW_B, YEAR))?.lohnsteuer).toBe(72000)
    })

    it('leaves out a Person B who keeps her data in her own account', async () => {
      const svc = withSpouse(false)
      await svc.write(SHADOW_B, YEAR, 'chLohnausweis.krankenkasseChf', '3593', CLAUDE)
      expect((await svc.overview(USER, YEAR)).annexes).toEqual([])
      await expect(svc.decideProposal(USER, YEAR, 'lstb.lohnsteuer', 'annehmen', 'B')).rejects.toMatchObject({ code: 'PERSON_B_OWNS_DATA' })
    })
  })

  describe('an assistant takes back its own entry (ADR-0052 amendment 2)', () => {
    const OTHER = { kind: 'assistent', name: 'Gemini' } as const

    it('clears an unconfirmed value the same assistant wrote, and its marking', async () => {
      await service.write(USER, YEAR, 'lstb.lohnsteuer', '700', CLAUDE)
      expect(await service.withdrawAssistantEntry(USER, YEAR, 'lstb.lohnsteuer', (p) => p?.kind === 'assistent' && p.name === 'Claude')).toBe('zurueckgenommen')
      expect((await lstb.findForUserAndYear(USER, YEAR))?.lohnsteuer ?? null).toBeNull()
      expect(markings.all()).toEqual([])
    })

    it('drops only its proposal on a value the user confirmed, the user value stays', async () => {
      await lstb.setField(USER, YEAR, 'lohnsteuer', asCents(70000))
      await service.write(USER, YEAR, 'lstb.lohnsteuer', '720', CLAUDE)
      expect(await service.withdrawAssistantEntry(USER, YEAR, 'lstb.lohnsteuer', (p) => p?.kind === 'assistent' && p.name === 'Claude')).toBe('vorschlag-entfernt')
      expect((await lstb.findForUserAndYear(USER, YEAR))?.lohnsteuer).toBe(70000)
      expect(markings.all()).toEqual([])
    })

    it('refuses a value the user entered or confirmed, and one another assistant wrote', async () => {
      await lstb.setField(USER, YEAR, 'lohnsteuer', asCents(70000))
      await expect(service.withdrawAssistantEntry(USER, YEAR, 'lstb.lohnsteuer', (p) => p?.kind === 'assistent' && p.name === 'Claude')).rejects.toMatchObject({ code: 'NOT_OWN_ENTRY' })
      await service.write(USER, YEAR, 'lstb.bruttoarbeitslohn', '5000', OTHER)
      await expect(service.withdrawAssistantEntry(USER, YEAR, 'lstb.bruttoarbeitslohn', (p) => p?.kind === 'assistent' && p.name === 'Claude')).rejects.toMatchObject({ code: 'NOT_OWN_ENTRY' })
      await service.write(USER, YEAR, 'rente.jahresbetrag', '1', CLAUDE)
      await confirmAsShown(service, USER, YEAR, 'anlageR')
      await expect(service.withdrawAssistantEntry(USER, YEAR, 'rente.jahresbetrag', (p) => p?.kind === 'assistent' && p.name === 'Claude')).rejects.toMatchObject({ code: 'NOT_OWN_ENTRY' })
    })

    it('marks values a non-user wrote another way as unconfirmed, with their source', async () => {
      await service.markUnconfirmed(USER, YEAR, ['lstb.lohnsteuer'], CLAUDE)
      expect(markings.all()).toEqual([{ userId: USER, taxYear: YEAR, key: 'lstb.lohnsteuer', provenance: CLAUDE, confirmed: false, proposal: null }])
    })

    it('marks all keys or none: a save that fails halfway leaves no marking behind', async () => {
      const failing = new Proxy(markings, {
        get: (target, prop, receiver) => {
          const value = Reflect.get(target, prop, receiver)
          if (prop !== 'save' || typeof value !== 'function') return value
          return async (...args: Parameters<FakeMarkingRepository['save']>) => {
            if (args[2].key === 'lstb.sozialversicherung') throw new Error('connection lost')
            return (value as FakeMarkingRepository['save']).apply(target, args)
          }
        },
      })
      const runner = new RollingBackTransactionRunner([markings])
      const transactional = new ConfirmationService(failing, fieldAccessFrom({ lstb, pension, capital: new FakeCapitalRepository(), rental }), new AuditService(new FakeAuditRepository()), undefined, undefined, runner)

      await expect(transactional.markUnconfirmed(USER, YEAR, ['lstb.lohnsteuer', 'lstb.sozialversicherung'], CLAUDE)).rejects.toThrow('connection lost')

      expect(markings.all()).toEqual([])
    })
  })

  it('stores „kirchensteuerpflichtig“ as a yes/no of its own and leaves the confession alone (#543)', async () => {
    await service.write(USER, YEAR, 'stammdaten.kirchensteuerpflichtig', 'false', CLAUDE)
    expect((await masterData.findByUserId(USER))?.kirchensteuerpflichtig).toBe(false)
    expect((await masterData.findByUserId(USER))?.religion ?? null).toBeNull()
    expect(await service.readRawValues(USER, YEAR, ['stammdaten.kirchensteuerpflichtig'])).toEqual({ 'stammdaten.kirchensteuerpflichtig': 'false' })
  })

  it('a proposal decision on a field without a proposal is a 404, an unknown key a 400', async () => {
    await expect(service.decideProposal(USER, YEAR, 'lstb.lohnsteuer', 'annehmen')).rejects.toMatchObject({ code: 'PROPOSAL_NOT_FOUND' })
    await expect(service.decideProposal(USER, YEAR, 'gewerbe.gewinn', 'annehmen')).rejects.toMatchObject({ code: 'FIELD_UNKNOWN' })
  })

  it('an unknown Anlage is a 400, never a silent no-op', async () => {
    await expect(service.confirmAnnex(USER, YEAR, 'anlageX' as never, [])).rejects.toMatchObject({ code: 'ANLAGE_UNKNOWN' })
  })

  it('writes into a Vermietungsobjekt by instance and refuses an object of another user', async () => {
    const own = await rental.create(USER, YEAR)
    const fremdes = await rental.create('user-2', YEAR)

    await service.write(USER, YEAR, `vermietung:${own.id}.mieteinnahmen`, '9000', CLAUDE)
    await expect(service.write(USER, YEAR, `vermietung:${fremdes.id}.mieteinnahmen`, '1', CLAUDE)).rejects.toMatchObject({ code: 'FIELD_NOT_FOUND' })

    expect((await rental.listForUserAndYear('user-2', YEAR))[0]?.mieteinnahmen).toBeNull()
    expect(await service.missing(USER, YEAR)).toEqual(['unbestaetigt.anlageV'])
  })

  it('the overview is scoped to the caller', async () => {
    await service.write('user-2', YEAR, 'lstb.lohnsteuer', '700', CLAUDE)
    expect(await service.overview(USER, YEAR)).toEqual({ annexes: [], tasks: [] })
    expect(await service.missing(USER, YEAR)).toEqual([])
  })

  it('supports writes to all remaining screens (profil, stammdaten, kopplung, interview, chLohnausweis, kind)', async () => {
    // 1. profil
    expect(await service.write(USER, YEAR, 'profil.firstName', 'Lena', CLAUDE)).toBe('geschrieben')
    expect((await profile.findByUserId(USER))?.firstName).toBe('Lena')

    // 2. stammdaten
    expect(await service.write(USER, YEAR, 'stammdaten.beruf', 'Software Engineer', CLAUDE)).toBe('geschrieben')
    expect((await masterData.findByUserId(USER))?.beruf).toBe('Software Engineer')

    // 3. kopplung
    expect(await service.write(USER, YEAR, 'kopplung.filingType', 'zusammen', CLAUDE)).toBe('geschrieben')
    expect((await link.findByUserAndYear(USER, YEAR))?.filingType).toBe('zusammen')

    // 4. interview
    expect(await service.write(USER, YEAR, 'interview.job', 'Angestellt', CLAUDE)).toBe('geschrieben')
    const answers = await interview.findAllForUserAndYear(USER, YEAR)
    expect(answers.find((a) => a.questionId === 'job')?.value).toBe('Angestellt')

    // 5. chLohnausweis
    expect(await service.write(USER, YEAR, 'chLohnausweis.bruttolohn-total', '120000', CLAUDE)).toBe('geschrieben')
    expect(await service.write(USER, YEAR, 'chLohnausweis.arbeitgeberName', 'Rheinpharma AG', CLAUDE)).toBe('geschrieben')
    const cert = await chSalary.findForUserAndYear(USER, YEAR)
    expect(cert?.fields['bruttolohn-total']).toBe(12000000)
    expect(cert?.nGre.arbeitgeberName).toBe('Rheinpharma AG')

    // 6. kind (with instance)
    const newChild = await child.create(USER, YEAR, { firstName: 'Noah', lastName: 'Brenner', geburtsdatum: '2020-01-01' })
    expect(await service.write(USER, YEAR, `kind:${newChild.id}.kinship`, '1', CLAUDE)).toBe('geschrieben')
    const kids = await child.listForUserAndYear(USER, YEAR)
    expect(kids[0]?.kinship).toBe('1')
  })

  it('compares, applies and restores the original counts for both currencies', async () => {
    for (const [key, count] of [['lstb.lohnsteuer', asCents], ['chLohnausweis.bruttolohn-total', asRappen]] as const) {
      await service.writeConfirmedByAdvisor(USER, YEAR, key, count(123401))
      const snapshot = await service.writeConfirmedByAdvisor(USER, YEAR, key, count(123402), count(123401))
      expect(snapshot).toMatchObject({ previousValue: 123401, appliedValue: 123402 })
      await expect(service.writeConfirmedByAdvisor(USER, YEAR, key, count(123403), count(123401))).rejects.toMatchObject({ code: 'ADVISOR_ACTION_STALE_CONFLICT' })
      await service.restoreByAdvisor(USER, YEAR, snapshot)
      expect(await service.readMarkedValue(USER, YEAR, key)).toBe(123401)
    }
  })

  it('supports advisor-confirmed writes and reads for commute (the workplace only with consent) and assessment', async () => {
    const resKm = await service.writeConfirmedByAdvisor(USER, YEAR, 'commute.oneWayKm', '32')
    expect(resKm.previousValue).toBeNull()
    const resHo = await service.writeConfirmedByAdvisor(USER, YEAR, 'commute.homeOfficeDays', '120')
    expect(resHo.previousValue).toBeNull()
    await service.writeConfirmedByAdvisor(USER, YEAR, 'commute.sickDays', '0')
    expect(await service.readRawValue(USER, YEAR, 'commute.sickDays')).toBe('0')

    const savedCommute = await commute.findForUserAndYear(USER, YEAR)
    expect(savedCommute?.oneWayKm).toBe(32)
    expect(savedCommute?.homeOfficeDays).toBe(120)
    expect(await service.readRawValue(USER, YEAR, 'commute.oneWayKm')).toBe('32')

    // The workplace is an address: without the personal-data consent the owl may not write it (ADR-0091).
    await expect(service.writeConfirmedByAdvisor(USER, YEAR, 'commute.workplace', 'Secret St 1')).rejects.toMatchObject({
      code: 'AI_WRITE_FORBIDDEN',
    })

    // Contradictory days off must be rejected
    await expect(service.writeConfirmedByAdvisor(USER, YEAR, 'commute.vacationDays', '300')).rejects.toMatchObject({
      code: 'ARBEITSTAGE_WIDERSPRUCH',
    })

    // Assessment fields + date
    await service.writeConfirmedByAdvisor(USER, YEAR, 'assessment.festgesetzteSteuer', '11450')
    await service.writeConfirmedByAdvisor(USER, YEAR, 'assessment.assessmentDate', '2026-06-15')
    const savedAssessment = await assessment.findForUserAndYear(USER, YEAR)
    expect(savedAssessment?.fields.festgesetzteSteuer).toBe(1145000)
    expect(savedAssessment?.assessmentDate).toBe('2026-06-15')
    expect(await service.readRawValue(USER, YEAR, 'assessment.festgesetzteSteuer')).toBe('11450')
  })

  describe('a Bescheid taken over (ADR-0098 §4)', () => {
    it('writes the Besteuerungsgrundlagen and the Erläuterungen like the five figures', async () => {
      await service.writeConfirmedByAdvisor(USER, 2024, 'assessment.homeofficeA', '1080')
      await service.writeConfirmedByAdvisor(USER, 2024, 'assessment.erlaeuterungen', 'Homeoffice an 180 statt 210 Tagen.')
      const saved = await assessment.findForUserAndYear(USER, 2024)
      expect(saved?.positions?.homeofficeA).toBe(108000)
      expect(saved?.explanations).toBe('Homeoffice an 180 statt 210 Tagen.')
      await expect(service.writeConfirmedByAdvisor(USER, 2024, 'assessment.homeofficeA', '-5')).rejects.toMatchObject({ code: 'FIELD_VALUE_INVALID' })
    })

    it('makes a year without a declaration an Eckjahr, whatever entry point the Bescheid came from', async () => {
      await service.writeConfirmedByAdvisor(USER, 2021, 'assessment.erstattung', '280')
      expect(assessment.externalYears.has(`${USER}::2021`)).toBe(true)
    })

    it('leaves a year the app keeps as it is', async () => {
      assessment.declaredYears.add(`${USER}::2024`)
      await service.writeConfirmedByAdvisor(USER, 2024, 'assessment.erstattung', '809')
      expect(assessment.externalYears.has(`${USER}::2024`)).toBe(false)
    })
  })

  it('enforces hard AI_WRITE_FORBIDDEN lock on profil, stammdaten, and kopplung in advisor write & restore paths', async () => {
    for (const key of ['profil.firstName', 'stammdaten.iban', 'kopplung.filingType']) {
      await expect(service.writeConfirmedByAdvisor(USER, YEAR, key, 'tampered')).rejects.toBeInstanceOf(ForbiddenError)
      await expect(service.writeConfirmedByAdvisor(USER, YEAR, key, 'tampered')).rejects.toMatchObject({
        code: 'AI_WRITE_FORBIDDEN',
      })
      await expect(
        service.restoreByAdvisor(USER, YEAR, { key, previousValue: null, appliedValue: 'tampered', previousMarking: null }),
      ).rejects.toMatchObject({
        code: 'AI_WRITE_FORBIDDEN',
      })
    }
    expect(await profile.findByUserId(USER)).toBeNull()
    expect(await masterData.findByUserId(USER)).toBeNull()
    expect(await link.findByUserAndYear(USER, YEAR)).toBeNull()
  })
  describe('tasks the assistant left for the user (#547)', () => {
    let tasks: AssistantTaskService
    let audit: FakeAuditRepository
    let svc: ConfirmationService

    beforeEach(() => {
      tasks = new AssistantTaskService(new FakeAssistantTaskRepository())
      audit = new FakeAuditRepository()
      svc = new ConfirmationService(
        markings,
        fieldAccessFrom({ lstb, pension, capital: new FakeCapitalRepository(), rental, profile, masterData, link, interview, chSalaryCertificate: chSalary, child, commute, assessment }),
        new AuditService(audit),
        undefined,
        tasks,
      )
    })

    it('a service without the task seam always answers with no tasks', async () => {
      expect(await service.overview(USER, YEAR)).toEqual({ annexes: [], tasks: [] })
    })

    it('the overview carries the open tasks even when no value is unconfirmed, and logs the read', async () => {
      const created = await tasks.create(USER, YEAR, { kind: 'konfession', text: 'Bitte trage deine Konfession ein.', assistant: 'Claude', clientId: 'client-claude' })
      if (!created.ok) throw new Error('setup')
      expect(await svc.overview(USER, YEAR)).toEqual({
        annexes: [],
        tasks: [{ id: created.task.id, kind: 'konfession', text: 'Bitte trage deine Konfession ein.', assistant: 'Claude', createdAt: created.task.createdAt.toISOString() }],
      })
      expect(audit.all()).toContainEqual(expect.objectContaining({ userId: USER, action: 'READ', resource: 'assistent-aufgabe' }))
    })

    it('the overview carries the tasks next to the unconfirmed values', async () => {
      await tasks.create(USER, YEAR, { kind: 'bestaetigen', text: 'Bitte bestätige die Anlage N.', assistant: 'Claude', clientId: 'client-claude' })
      await svc.write(USER, YEAR, 'lstb.bruttoarbeitslohn', '50000', CLAUDE)
      const overview = await svc.overview(USER, YEAR)
      expect(overview.annexes.map((a) => a.annex)).toEqual(['anlageN'])
      expect(overview.tasks.map((t) => t.kind)).toEqual(['bestaetigen'])
    })

    it('settling or discarding a task takes it out of the overview', async () => {
      const a = await tasks.create(USER, YEAR, { kind: 'konfession', text: 'Erste Aufgabe', assistant: 'Claude', clientId: 'client-claude' })
      const b = await tasks.create(USER, YEAR, { kind: 'sonstiges', text: 'Zweite Aufgabe', assistant: 'Claude', clientId: 'client-claude' })
      if (!a.ok || !b.ok) throw new Error('setup')
      expect((await svc.decideTask(USER, YEAR, a.task.id, 'erledigt')).tasks.map((t) => t.id)).toEqual([b.task.id])
      expect((await svc.decideTask(USER, YEAR, b.task.id, 'verworfen')).tasks).toEqual([])
      expect((await tasks.listForAssistant(USER, YEAR, 'client-claude')).map((t) => t.status)).toEqual(['erledigt', 'verworfen'])
    })

    it('a task of another user, or one that is not there, is not found', async () => {
      const created = await tasks.create('user-2', YEAR, { kind: 'konfession', text: 'Fremde Aufgabe', assistant: 'Claude', clientId: 'client-claude' })
      if (!created.ok) throw new Error('setup')
      await expect(svc.decideTask(USER, YEAR, created.task.id, 'erledigt')).rejects.toMatchObject({ code: 'TASK_NOT_FOUND' })
      await expect(service.decideTask(USER, YEAR, 'nope', 'erledigt')).rejects.toMatchObject({ code: 'TASK_NOT_FOUND' })
      expect(await tasks.listOpen('user-2', YEAR)).toHaveLength(1)
    })
  })
})
