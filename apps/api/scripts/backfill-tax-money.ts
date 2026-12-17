import { PrismaClient } from '@prisma/client'
import { createDatabaseAdapter } from '../src/common/database-adapter.js'
import { PerUserFieldKeyRing } from '../src/keystore/per-user-field-encryption.js'
import { PrismaUserKeyStore } from '../src/keystore/user-key-store.prisma.js'
import { resolveFieldEncryptionKey } from '../src/prisma/field-encryption-key.js'
import { prismaRotationStore, rotationKeys } from '../src/prisma/field-key-rotation.js'
import { backfillTaxMoney } from '../src/prisma/tax-money-backfill.js'

async function run(args: string[]) {
  if (args.length && (args.length !== 1 || args[0] !== '--apply')) throw new Error('Expected only --apply')
  const apply = args.length === 1
  const keys = rotationKeys(resolveFieldEncryptionKey(process.env))
  const prisma = new PrismaClient({ adapter: createDatabaseAdapter() })
  const store = process.env.KEYSTORE_DATABASE_URL ? new PrismaUserKeyStore() : undefined
  try {
    const userKeyRing = store && new PerUserFieldKeyRing({ keyStore: store })
    const counts = await backfillTaxMoney(prismaRotationStore(prisma), keys, { apply, userKeyRing })
    console.log(JSON.stringify({ mode: apply ? 'apply' : 'preview', ...counts }))
    if (counts.conflicts || counts.unreadable) process.exitCode = 1
  } finally {
    await prisma.$disconnect()
    await store?.onModuleDestroy()
  }
}

run(process.argv.slice(2)).catch(() => {
  console.error('Money migration stopped. Check arguments, database access and key configuration.')
  process.exitCode = 1
})
