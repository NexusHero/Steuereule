import { exactRappenFromText } from '@steuereule/core'
// Saving the Anlage-N-Gre facts writes the known N-Gre fields only. The keys of the body are the
// client's (CodeQL #128): one that is no N-Gre field never reaches the repository.
import { describe, expect, it } from 'vitest'
import { AuditService } from '../src/audit/audit.service.js'
import { ChSalaryCertificateService } from '../src/ch-salary-certificate/ch-salary-certificate.service.js'
import type { NGreDetails } from '../src/ch-salary-certificate/ch-salary-certificate.repository.js'
import type { PutNGreDto } from '../src/ch-salary-certificate/dto/ch-item.dto.js'
import { FakeAuditRepository } from './fakes/fake-audit.repository.js'
import { FakeChSalaryCertificateRepository } from './fakes/fake-ch-salary-certificate.repository.js'
import { FakeInterviewAnswerRepository } from './fakes/fake-interview-answer.repository.js'

const YEAR = 2025

function serviceWithSpy() {
  const repository = new FakeChSalaryCertificateRepository()
  const written: Partial<NGreDetails>[] = []
  const setNGre = repository.setNGre.bind(repository)
  repository.setNGre = (userId, taxYear, details) => {
    written.push({ ...details })
    return setNGre(userId, taxYear, details)
  }
  const service = new ChSalaryCertificateService(repository, new FakeInterviewAnswerRepository(), new AuditService(new FakeAuditRepository()))
  return { service, written }
}

describe('saving the N-Gre facts', () => {
  it('writes text and amount fields as text, null as null, and the yes/no facts as they are', async () => {
    const { service, written } = serviceWithSpy()
    await service.setNGre('u', YEAR, { arbeitgeberName: 'Muster AG', familienzulagenChf: exactRappenFromText('2400'), krankentaggeldChf: null, specialCases: true, kvZuschussAnspruch: false })
    expect(written).toEqual([{ arbeitgeberName: 'Muster AG', familienzulagenChf: exactRappenFromText('2400'), krankentaggeldChf: null, nGreSonderfaelle: true, kvZuschussAnspruch: false }])
  })

  it('passes on no key that is not an N-Gre field', async () => {
    const { service, written } = serviceWithSpy()
    const body = JSON.parse('{"arbeitgeberName":"Muster AG","constructor":"x","__proto__":{"polluted":"y"},"userId":"someone-else"}') as PutNGreDto
    await service.setNGre('u', YEAR, body)
    expect(written).toEqual([{ arbeitgeberName: 'Muster AG' }])
    expect(Object.getPrototypeOf(written[0])).toBe(Object.prototype)
  })
})
