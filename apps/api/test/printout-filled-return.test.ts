// ADR-0127 §2: the filled return is the one state the printout and the electronic transmission both read.
import { PRINTABLE_YEARS } from '@steuereule/core'
import { describe, expect, it } from 'vitest'
import { AuditService } from '../src/audit/audit.service.js'
import type { CommuteRepository } from '../src/commute/commute.repository.js'
import { amountInCents, FIELD_KINDS } from '../src/printout/filled-return.js'
import { FIELD_SETS } from '../src/printout/form-renderer.js'
import { PrintoutService } from '../src/printout/printout.service.js'
import { taxCaseReaderOver } from '../src/tax-case/repository-tax-case.reader.js'
import { UnlockService } from '../src/unlock/unlock.service.js'
import { FakeAuditRepository } from './fakes/fake-audit.repository.js'
import { FakeCapitalRepository } from './fakes/fake-capital.repository.js'
import { FakeChSalaryCertificateRepository } from './fakes/fake-ch-salary-certificate.repository.js'
import { FakeChildRepository } from './fakes/fake-child.repository.js'
import { FakeInterviewAnswerRepository } from './fakes/fake-interview-answer.repository.js'
import { FakeLinkRepository } from './fakes/fake-link.repository.js'
import { FakeLstbRepository } from './fakes/fake-lstb.repository.js'
import { FakeMarkingRepository } from './fakes/fake-marking.repository.js'
import { FakeMasterDataRepository } from './fakes/fake-master-data.repository.js'
import { FakePensionRepository } from './fakes/fake-pension.repository.js'
import { FakeProfileRepository } from './fakes/fake-profile.repository.js'
import { FakeRentalRepository } from './fakes/fake-rental.repository.js'
import { fixedUnlockRepository, stubPaymentProvider } from './fakes/fake-unlock.repository.js'

const TEMPLATES_BASE = new URL('../assets/vordrucke/', import.meta.url)

async function service(options: { iban?: string | null; paid?: boolean } = {}) {
  const profile = new FakeProfileRepository()
  const masterData = new FakeMasterDataRepository()
  const lstb = new FakeLstbRepository()
  await profile.upsert('u1', { firstName: 'Anna', lastName: 'Beispiel', steuerId: '02476291358', steuernummer: '2010304050' })
  await masterData.save('u1', {
    geburtsdatum: '1990-04-12', strasse: 'Musterstraße', hausnummer: '12', plz: '01067', wohnort: 'Dresden',
    religion: 'VD', familienstand: 'ledig', iban: options.iban === undefined ? 'DE89370400440532013000' : options.iban, finanzamt: 'Dresden-Nord',
  } as never)
  lstb.seed({ userId: 'u1', taxYear: 2025, bruttoarbeitslohn: '42000', lohnsteuer: '6000', sozialversicherung: '8000' })
  const commute: CommuteRepository = { findForUserAndYear: async () => null, save: async (_u, _y, e) => e }
  const resources: string[] = []
  const audit = new FakeAuditRepository()
  const append = audit.append.bind(audit)
  audit.append = (entry) => {
    resources.push(entry.resource)
    return append(entry)
  }
  const printout = new PrintoutService(
    taxCaseReaderOver({ profile, masterData, wageTaxCertificate: lstb, pension: new FakePensionRepository(), capital: new FakeCapitalRepository(), rental: new FakeRentalRepository(), salaryStatement: new FakeChSalaryCertificateRepository(), children: new FakeChildRepository(), coupling: new FakeLinkRepository(), interview: new FakeInterviewAnswerRepository(), commute }),
    new FakeMarkingRepository(),
    new UnlockService(fixedUnlockRepository(options.paid ?? false), stubPaymentProvider('cs_1'), 'http://localhost:8081'),
    new AuditService(audit),
    TEMPLATES_BASE,
  )
  return { printout, resources }
}

it('advertises exactly the available form sets to guests', () => {
  expect(Object.keys(FIELD_SETS).map(Number)).toEqual(PRINTABLE_YEARS)
})

describe('PrintoutService.filledReturn (ADR-0127 §2)', () => {
  it('hands out the copies the printout prints, without the payment', async () => {
    const { printout, resources } = await service({ paid: false })
    const { filled, missing } = await printout.filledReturn('u1', 2025, 'uebermittlung-pruefung')
    expect(missing).toEqual([])
    expect(filled.taxYear).toBe(2025)
    expect(filled.persons).toEqual(['Anna Beispiel'])
    expect(filled.forms.map((form) => form.formular)).toContain('anlage-n')
    expect(resources).toEqual(['uebermittlung-pruefung'])
  })

  it('holds exactly the values the live form view shows of the same year', async () => {
    const { printout } = await service()
    const { filled } = await printout.filledReturn('u1', 2025, 'uebermittlung-pruefung')
    const live = await printout.liveValues('u1', 2025)
    expect(filled.forms).toEqual(live.forms.map((form) => ({ formular: form.formular, instances: form.instances.map(({ lines: _lines, ...copy }) => copy) })))
  })

  it('names the same blockers as the printout check', async () => {
    const { printout } = await service({ iban: null })
    const { missing } = await printout.filledReturn('u1', 2025, 'uebermittlung-pruefung')
    expect(missing).toEqual((await printout.check('u1', 2025)).missing)
    expect(missing).toContain('iban')
  })

  it('knows no return for a year without measured forms', async () => {
    const { printout } = await service()
    await expect(printout.filledReturn('u1', 2019, 'uebermittlung-pruefung')).rejects.toMatchObject({ code: 'VORDRUCKE_MISSING' })
  })

  it('names the kind of every value, and every amount reads as a number', async () => {
    const { printout } = await service()
    const { filled } = await printout.filledReturn('u1', 2025, 'uebermittlung-pruefung')
    const values = filled.forms.flatMap((form) => form.instances.flatMap((copy) => Object.entries(copy.values)))
    expect(values.length).toBeGreaterThan(0)
    for (const [id, value] of values) {
      const kind = filled.kinds[id]
      expect(kind, id).toBeDefined()
      if (kind === 'euro' || kind === 'euroCent') expect(amountInCents(kind, value), `${id} = ${String(value)}`).not.toBeNull()
    }
    expect(filled.kinds['anlN.kz110']).toBe('euro')
    expect(amountInCents('euro', '42000')).toBe(4_200_000)
  })
})

describe('amountInCents (ADR-0127 §2)', () => {
  it.each([
    ['euro', '0', 0],
    ['euro', '1234', 123_400],
    ['euro', '-50', -5_000],
    ['euroCent', '12,00', 1_200],
    ['euroCent', '-0,05', -5],
  ] as const)('reads %s "%s"', (kind, value, cents) => {
    expect(amountInCents(kind, value)).toBe(cents)
  })

  it.each([
    ['euro', '1.234'],
    ['euro', '12,50'],
    ['euro', ''],
    ['euroCent', '12'],
    ['euroCent', '12,5'],
    ['text', '100'],
    ['kreuz', true],
  ] as const)('reads no amount from %s "%s"', (kind, value) => {
    expect(amountInCents(kind, value)).toBeNull()
  })

  it('knows the kind of every field of every measured year', () => {
    for (const fieldSet of Object.values(FIELD_SETS)) {
      const unknown = fieldSet.felder.filter((field) => !(FIELD_KINDS as readonly string[]).includes(field.art)).map((field) => field.id)
      expect(unknown, String(fieldSet.jahr)).toEqual([])
    }
  })
})
