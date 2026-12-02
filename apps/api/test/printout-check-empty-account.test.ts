// An account with a profile and nothing else for the year, as the signed-in DAST account has: the printout check and
// the checkout must answer with what is missing, never with a 500 (ZAP, signed-in scan of the production stack).
import { describe, expect, it } from 'vitest'
import { AuditService } from '../src/audit/audit.service.js'
import { DomainError } from '../src/common/domain-error.js'
import { PrintoutService } from '../src/printout/printout.service.js'
import { UnlockService } from '../src/unlock/unlock.service.js'
import type { CommuteRepository } from '../src/commute/commute.repository.js'
import { fixedUnlockRepository, stubPaymentProvider } from './fakes/fake-unlock.repository.js'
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
import { taxCaseReaderOver } from '../src/tax-case/repository-tax-case.reader.js'

const TEMPLATES_BASE = new URL('../assets/vordrucke/', import.meta.url)

async function onlyAProfile() {
  const profile = new FakeProfileRepository()
  await profile.upsert('u1', { firstName: 'Zap', lastName: 'Dast', steuerId: '02476291358', steuernummer: '18181508155' })
  const commute: CommuteRepository = { findForUserAndYear: async () => null, save: async (_u, _y, e) => e }
  const reader = taxCaseReaderOver({
    profile,
    masterData: new FakeMasterDataRepository(),
    wageTaxCertificate: new FakeLstbRepository(),
    pension: new FakePensionRepository(),
    capital: new FakeCapitalRepository(),
    rental: new FakeRentalRepository(),
    salaryStatement: new FakeChSalaryCertificateRepository(),
    children: new FakeChildRepository(),
    coupling: new FakeLinkRepository(),
    interview: new FakeInterviewAnswerRepository(),
    commute,
  })
  const unlock = new UnlockService(fixedUnlockRepository(false), stubPaymentProvider('cs_1'), 'http://localhost:8081')
  return new PrintoutService(reader, new FakeMarkingRepository(), unlock, new AuditService(new FakeAuditRepository()), TEMPLATES_BASE)
}

describe('printout of an account with only a profile', () => {
  it('the check answers with what is missing', async () => {
    const service = await onlyAProfile()
    const check = await service.checkForUser('u1', 2025)
    // The profile holds the name and both tax numbers; everything else of the master data is still open.
    expect(check).toEqual({
      missing: ['geburtsdatum', 'strasse', 'hausnummer', 'plz', 'wohnort', 'religion', 'familienstand', 'iban', 'finanzamt'],
      missingChildFields: [],
      hints: [],
    })
  })

  it('the checkout refuses with a client error, not an unexpected one', async () => {
    const service = await onlyAProfile()
    const outcome = await service.startCheckout('u1', 2025).then(
      () => 'started',
      // A DomainError of a client kind is a 4xx; anything else would surface as an unexpected 500.
      (error: unknown) => (error instanceof DomainError && error.kind !== 'unavailable' ? 'client error' : `unexpected: ${String(error)}`),
    )
    expect(outcome).toBe('client error')
  })
})
