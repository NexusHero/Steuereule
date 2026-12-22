import { Inject, Injectable } from '@nestjs/common'
import { ENCRYPTED_PRISMA, type EncryptedPrismaClient } from '../prisma/encrypted-prisma.provider.js'
import type { DraftKey, YearDraft, YearDraftRepository } from './year-draft.service.js'
import { ConflictError } from '../common/domain-error.js'

@Injectable()
export class PrismaYearDraftRepository implements YearDraftRepository {
  constructor(@Inject(ENCRYPTED_PRISMA) private readonly db: EncryptedPrismaClient) {}

  async read(key: DraftKey) {
    const row = await this.db.yearDraft.findUnique({ where: { userId_taxYear_area: key } })
    return { revision: row?.revision ?? 0, payload: row?.payload ?? null }
  }

  async replace(key: DraftKey, next: YearDraft) {
    const data = { ...key, ...next }
    const changed = () => new ConflictError('DRAFT_CHANGED', 'Der Entwurf hat sich geändert. Bitte öffne ihn erneut.')
    if (next.revision === 1) {
      try { await this.db.yearDraft.create({ data }) }
      catch (error) {
        if (error instanceof Error && 'code' in error && error.code === 'P2002') throw changed()
        throw error
      }
    } else {
      const updated = await this.db.yearDraft.updateMany({ where: { ...key, revision: next.revision - 1 }, data })
      if (updated.count !== 1) throw changed()
    }
  }
}
