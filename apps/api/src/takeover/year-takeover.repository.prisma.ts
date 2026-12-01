import { Inject, Injectable } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import { ENCRYPTED_PRISMA, type EncryptedPrismaClient } from '../prisma/encrypted-prisma.provider.js'
import { alreadyTakenOver, type TaxYearRolloverRecord, type TaxYearRolloverRepository } from './year-takeover.repository.js'

@Injectable()
export class PrismaYearTakeoverRepository implements TaxYearRolloverRepository {
  // The client that joins a `TransactionRunner.run`: the record commits or rolls back with the copied values.
  constructor(@Inject(ENCRYPTED_PRISMA) private readonly prisma: EncryptedPrismaClient) {}

  async findForUserAndYear(userId: string, taxYear: number): Promise<TaxYearRolloverRecord | null> {
    return this.prisma.yearTakeover.findUnique({
      where: { userId_taxYear: { userId, taxYear } },
    })
  }

  async record(userId: string, taxYear: number, lastYear: number): Promise<TaxYearRolloverRecord> {
    try {
      return await this.prisma.yearTakeover.create({
        data: { userId, taxYear, lastYear },
      })
    } catch (error) {
      // A concurrent takeover of the same year committed first: the unique index (userId, steuerjahr) refuses this one.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw alreadyTakenOver()
      throw error
    }
  }

  async deleteForUser(userId: string): Promise<number> {
    const res = await this.prisma.yearTakeover.deleteMany({ where: { userId } })
    return res.count
  }

  async listForUser(userId: string): Promise<TaxYearRolloverRecord[]> {
    return this.prisma.yearTakeover.findMany({
      where: { userId },
      orderBy: { taxYear: 'asc' },
    })
  }
}
