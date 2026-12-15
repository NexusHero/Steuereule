import { centsFromEuro } from '@steuereule/core'
// ADR-0128: the electronic retrieval of the Steuerbescheid. The port, the switch and the placeholder source; no ERiC.
// The values go through the real confirmation path, so the rule that the user wins (ADR-0111) is the one tested.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AuditService } from '../src/audit/audit.service.js'
import { ConfirmationService } from '../src/confirmation/confirmation.service.js'
import { fieldAccessFrom } from '../src/confirmation/field-access.js'
import { NoticeRetrievalService } from '../src/notice-retrieval/notice-retrieval.service.js'
import type { NoticeSource, RetrievedNotice } from '../src/notice-retrieval/notice-source.js'
import { UnavailableNoticeSource } from '../src/notice-retrieval/unavailable-notice-source.js'
import { FakeAssessmentRepository } from './fakes/fake-assessment.repository.js'
import { FakeAuditRepository } from './fakes/fake-audit.repository.js'
import { FakeCapitalRepository } from './fakes/fake-capital.repository.js'
import { FakeLstbRepository } from './fakes/fake-lstb.repository.js'
import { FakeMarkingRepository } from './fakes/fake-marking.repository.js'
import { FakePensionRepository } from './fakes/fake-pension.repository.js'
import { FakeRentalRepository } from './fakes/fake-rental.repository.js'

const NOTICE: RetrievedNotice = {
  assessmentDate: '2026-09-14',
  amounts: { bruttoarbeitslohnA: 42000, festgesetzteSteuer: 6100, erstattung: -120 },
  explanations: 'Die Kosten für Arbeitsmittel wurden gekürzt.',
}
const FROM_TAX_OFFICE = { kind: 'finanzamt', reportId: 'bescheid-2025' }

function build(options: { source?: NoticeSource; notice?: RetrievedNotice | null; taxId?: string | null } = {}) {
  const asked: { taxId: string; taxYear: number }[] = []
  const source: NoticeSource = options.source ?? {
    available: true,
    retrieve: async (taxId: string, taxYear: number) => {
      asked.push({ taxId, taxYear })
      return options.notice === undefined ? NOTICE : options.notice
    },
  }
  const assessment = new FakeAssessmentRepository()
  const markings = new FakeMarkingRepository()
  const access = fieldAccessFrom({ lstb: new FakeLstbRepository(), pension: new FakePensionRepository(), capital: new FakeCapitalRepository(), rental: new FakeRentalRepository(), assessment })
  const confirmation = new ConfirmationService(markings, access, new AuditService(new FakeAuditRepository()))
  const audit: { userId: string; action: string; resource: string }[] = []
  const profiles = { findByUserId: async () => (options.taxId === null ? null : ({ steuerId: options.taxId ?? '02476291358' } as never)) }
  const service = new NoticeRetrievalService(source, profiles, confirmation, { append: async (entry: { userId: string; action: string; resource: string }) => void audit.push(entry) })
  return { service, assessment, markings, audit, asked }
}

describe('NoticeRetrievalService (ADR-0128)', () => {
  const before = process.env.ELSTER_NOTICE_RETRIEVAL_ENABLED
  beforeEach(() => {
    process.env.ELSTER_NOTICE_RETRIEVAL_ENABLED = 'on'
  })
  afterEach(() => {
    if (before === undefined) delete process.env.ELSTER_NOTICE_RETRIEVAL_ENABLED
    else process.env.ELSTER_NOTICE_RETRIEVAL_ENABLED = before
  })

  it('is off by default: without the switch nothing is retrieved, even with a source', async () => {
    delete process.env.ELSTER_NOTICE_RETRIEVAL_ENABLED
    const { service, asked } = build()
    expect(service.available).toBe(false)
    await expect(service.retrieve('u1', 2025)).rejects.toMatchObject({ code: 'NOTICE_RETRIEVAL_UNAVAILABLE', kind: 'not-found' })
    expect(asked).toEqual([])
  })

  it('stays off with the switch on while the source is the placeholder (this build), and the placeholder refuses itself', async () => {
    const placeholder = new UnavailableNoticeSource()
    const { service, assessment } = build({ source: placeholder })
    expect(service.available).toBe(false)
    await expect(service.retrieve('u1', 2025)).rejects.toMatchObject({ code: 'NOTICE_RETRIEVAL_UNAVAILABLE' })
    await expect(placeholder.retrieve()).rejects.toMatchObject({ code: 'NOTICE_RETRIEVAL_UNAVAILABLE' })
    expect(await assessment.findForUserAndYear('u1', 2025)).toBeNull()
  })

  it('asks with the tax ID of the profile and refuses without one', async () => {
    const { service, asked } = build()
    await service.retrieve('u1', 2025)
    expect(asked).toEqual([{ taxId: '02476291358', taxYear: 2025 }])
    await expect(build({ taxId: null }).service.retrieve('u1', 2025)).rejects.toMatchObject({ code: 'TAX_ID_MISSING', kind: 'unprocessable' })
  })

  it('writes nothing while the tax administration has no Bescheid of the year', async () => {
    const { service, assessment, audit } = build({ notice: null })
    expect(await service.retrieve('u1', 2025)).toEqual({ status: 'nicht-vorhanden' })
    expect(await assessment.findForUserAndYear('u1', 2025)).toBeNull()
    expect(audit).toEqual([])
  })

  it('fills an empty Bescheid, unconfirmed and marked as from the tax office, and writes the audit row', async () => {
    const { service, assessment, markings, audit } = build()
    expect(await service.retrieve('u1', 2025)).toEqual({
      status: 'abgeholt',
      filled: ['bruttoarbeitslohnA', 'festgesetzteSteuer', 'erstattung', 'assessmentDate', 'erlaeuterungen'],
      proposed: [],
    })
    const record = await assessment.findForUserAndYear('u1', 2025)
    expect(record?.positions).toMatchObject({ bruttoarbeitslohnA: 4200000 })
    expect(record?.fields).toMatchObject({ festgesetzteSteuer: 610000, erstattung: -12000 })
    expect(record?.assessmentDate).toBe('2026-09-14')
    expect(record?.explanations).toBe(NOTICE.explanations)
    expect(markings.all().find((m) => m.key === 'assessment.festgesetzteSteuer')).toMatchObject({ provenance: FROM_TAX_OFFICE, confirmed: false })
    expect(audit).toEqual([{ userId: 'u1', action: 'WRITE', resource: 'bescheid-abholung' }])
  })

  it('the user wins: an entered value stays and the retrieved one is offered beside it', async () => {
    const { service, assessment, markings } = build()
    await assessment.setField('u1', 2025, 'festgesetzteSteuer', centsFromEuro(6000))
    await assessment.setField('u1', 2025, 'bruttoarbeitslohnA', centsFromEuro(42000))
    await assessment.setDate('u1', 2025, '2026-09-01')
    const result = await service.retrieve('u1', 2025)
    expect(result).toEqual({ status: 'abgeholt', filled: ['erstattung', 'erlaeuterungen'], proposed: ['festgesetzteSteuer', 'assessmentDate'] })
    const record = await assessment.findForUserAndYear('u1', 2025)
    expect(record?.fields.festgesetzteSteuer).toBe(600000)
    expect(record?.assessmentDate).toBe('2026-09-01')
    expect(markings.all().find((m) => m.key === 'assessment.festgesetzteSteuer')?.proposal).toEqual({ value: '6100', provenance: FROM_TAX_OFFICE })
  })

  it('leaves out an amount the Bescheid cannot hold instead of rounding it, and a date that is none', async () => {
    const { service, assessment } = build({ notice: { assessmentDate: '14.09.2026', amounts: { festgesetzteSteuer: 6100.5, bruttoarbeitslohnA: -1, erstattung: 80 }, explanations: null } })
    expect(await service.retrieve('u1', 2025)).toEqual({ status: 'abgeholt', filled: ['erstattung'], proposed: [] })
    expect((await assessment.findForUserAndYear('u1', 2025))?.assessmentDate).toBeNull()
  })

  it('retrieving twice changes nothing the second time', async () => {
    const { service } = build()
    await service.retrieve('u1', 2025)
    expect(await service.retrieve('u1', 2025)).toEqual({ status: 'abgeholt', filled: [], proposed: [] })
  })
})
