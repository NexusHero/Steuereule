import { DRAFT_AREAS } from '@steuereule/core'
import { SCHEMA_MODEL } from '../prisma/schema-model.js'
import type { PrismaClient } from '@prisma/client'
import { moveOwnedRows, type OwnedRowDelegate } from '../prisma/owned-row-move.js'
import { allowErasure } from './erasure.prisma.js'
import { delegateName, genericDeletionEntries } from './personal-data-registry.js'

type TransactionClient = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0]

interface Table extends OwnedRowDelegate {
  count(args: { where: Record<string, unknown> }): Promise<number>
  deleteMany(args: { where: Record<string, unknown> }): Promise<{ count: number }>
}

const HAS_TAX_YEAR = new Set(SCHEMA_MODEL.datamodel.models.filter((model) => model.fields.some((field) => field.name === 'taxYear')).map((model) => model.name))

/**
 * API-2: Person B joins A's return with an own account. What A recorded for B under the shadow id of that year
 * (`spouse_<A>_<year>`) is B's data: it moves into B's account where B has nothing for the year yet, and is
 * deleted where B already keeps her own — so no row is left under a shadow id nobody reads any more. Every
 * table of the registry, in its order; the access-log rows of those figures move with them.
 */
export async function moveShadowDataToAccount(tx: TransactionClient, shadowId: string, accountId: string, taxYear: number): Promise<void> {
  await allowErasure(tx, [shadowId])
  const from = { userId: shadowId }
  for (const entry of genericDeletionEntries()) {
    const table = (tx as unknown as Record<string, Table>)[delegateName(entry.model)]!
    if ((await table.count({ where: from })) === 0) continue
    if (entry.model === 'YearDraft') {
      for (const area of DRAFT_AREAS) {
        const where = { ...from, taxYear, area }
        if (!await table.count({ where })) continue
        if (await table.count({ where: { userId: accountId, taxYear, area } })) await table.deleteMany({ where })
        else await moveOwnedRows(table, entry.model, where, accountId)
      }
      continue
    }
    const taken = await table.count({ where: HAS_TAX_YEAR.has(entry.model) ? { userId: accountId, taxYear } : { userId: accountId } })
    // Re-keyed for B (ADR-0110): the shadow's values are under A's key, which A's account deletion destroys.
    if (taken === 0) await moveOwnedRows(table, entry.model, from, accountId)
    else await table.deleteMany({ where: from })
  }
  await tx.taxDataAccessLog.updateMany({ where: from, data: { userId: accountId } })
}
