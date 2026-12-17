import { Inject, Injectable } from '@nestjs/common'
import { loadCents, storeCents } from '../prisma/tax-money.js'
import { acceptsAnswer, isAmountStep } from './answers.js'
import { ENCRYPTED_PRISMA, type EncryptedPrismaClient } from '../prisma/encrypted-prisma.provider.js'
import type { InterviewAnswerRecord, InterviewAnswerRepository, WriteAnswerParams } from './interview-answer.repository.js'

/** Thrown when a decrypted InterviewAnswer.value doesn't shape-validate as an accepted value for its own questionId. */
export class InterviewAnswerIntegrityError extends Error {
  constructor(questionId: string) {
    super(
      `InterviewAnswer.value for questionId "${questionId}" failed to decrypt to a valid value — the stored ciphertext may be corrupted.`,
    )
    this.name = 'InterviewAnswerIntegrityError'
  }
}

@Injectable()
export class PrismaInterviewAnswerRepository implements InterviewAnswerRepository {
  constructor(@Inject(ENCRYPTED_PRISMA) private readonly prisma: EncryptedPrismaClient) {}

  async findAllForUserAndYear(userId: string, taxYear: number): Promise<InterviewAnswerRecord[]> {
    const rows = await this.prisma.interviewAnswer.findMany({ where: { userId, taxYear } })
    return rows.map((row) => {
      const { questionId } = row
      try {
        const value = isAmountStep(questionId) && row.value !== 'spaeter' ? loadCents(row.value) : row.value
        if (value !== null && acceptsAnswer(questionId, value)) return { questionId, value, updatedAt: row.updatedAt }
      } catch {
        // Keep invalid ciphertext and amounts out of error reports.
      }
      throw new InterviewAnswerIntegrityError(questionId)
    })
  }

  async write(params: WriteAnswerParams): Promise<void> {
    const { userId, taxYear, questionId, openItems } = params
    if (params.value === '') {
      await this.prisma.interviewAnswer.deleteMany({
        where: { userId, taxYear, questionId },
      })
      return
    }
    if (!acceptsAnswer(questionId, params.value)) throw new InterviewAnswerIntegrityError(questionId)
    const value = typeof params.value === 'number' ? storeCents(params.value)! : params.value
    await this.prisma.$transaction([
      this.prisma.interviewAnswer.upsert({
        where: { userId_taxYear_questionId: { userId, taxYear, questionId } },
        create: { userId, taxYear, questionId, value },
        update: { value },
      }),
      this.prisma.taxDataAccessLog.create({
        data: { userId, action: 'WRITE', resource: 'interview' },
      }),
      this.prisma.taxYear.upsert({
        where: { userId_taxYear: { userId, taxYear } },
        create: { userId, taxYear, baseEstimate: 0, openItems, openConflicts: 0 },
        update: { openItems },
      }),
    ])
  }
}
