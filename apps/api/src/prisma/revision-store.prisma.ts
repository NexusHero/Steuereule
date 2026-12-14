import { Inject, Injectable } from '@nestjs/common'
import { RevisionStore } from '../common/revision-store.js'
import { ENCRYPTED_PRISMA, type EncryptedPrismaClient } from './encrypted-prisma.provider.js'

@Injectable()
export class PostgresRevisionStore extends RevisionStore {
  constructor(@Inject(ENCRYPTED_PRISMA) private readonly db: EncryptedPrismaClient) { super() }

  async advance(owner: string, revision: string) {
    await this.db.$executeRaw`INSERT INTO app_rls.case_revision (owner_id, revision) VALUES (${owner}, ${revision}::uuid)
      ON CONFLICT (owner_id) DO UPDATE SET revision = EXCLUDED.revision`
  }

  async current(owner: string) {
    const rows = await this.db.$queryRaw<{ revision: string }[]>`SELECT revision FROM app_rls.case_revision WHERE owner_id = ${owner}`
    return rows[0]?.revision ?? 'empty'
  }
}
