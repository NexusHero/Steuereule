// Rotates PRISMA_FIELD_ENCRYPTION_KEY (ADR-0008, REQ-003): re-encrypts every value the schema marks
// `/// @encrypted` that is still under a retired key, so the retired key can be dropped from
// PRISMA_FIELD_DECRYPTION_KEYS afterwards. The procedure is in infra/README.md ("Rotating the field key").
//
//   pnpm --filter @steuereule/api rotate:field-key            re-encrypt, then report per model
//   pnpm --filter @steuereule/api rotate:field-key --check    report only; exits 1 while anything is left
//   pnpm --filter @steuereule/api rotate:field-key --per-user [--check] [--owner=<userId>,…]
//       ADR-0110 step 3: moves every global-key value (and every per-user value of a row that changed owner)
//       to the row owner's keystore key, user by user with --owner, or all rows. Needs KEYSTORE_DATABASE_URL and
//       KEYSTORE_MASTER_KEY as the API has them. Run it only once the API runs with FIELD_ENCRYPTION_PER_USER=read
//       or write everywhere, or an instance on the old release could not read the moved rows.
//
// Reads the keys the app reads (PRISMA_FIELD_ENCRYPTION_KEY, PRISMA_FIELD_DECRYPTION_KEYS). Idempotent and
// resumable: a value already under the current key is skipped. It exits 1 when a value is under a key that is
// not configured (it is left untouched), or when values are still under a retired key after the run.
import { pathToFileURL } from 'node:url'
import { PrismaClient } from '@prisma/client'
import { PerUserFieldKeyRing } from '../src/keystore/per-user-field-encryption.js'
import { PrismaUserKeyStore } from '../src/keystore/user-key-store.prisma.js'
import { resolveFieldEncryptionKey } from '../src/prisma/field-encryption-key.js'
import { prismaRotationStore, rotateFieldEncryption, rotationKeys, type RotationCount } from '../src/prisma/field-key-rotation.js'
import { createDatabaseAdapter } from '../src/common/database-adapter.js'

export interface RotateOptions {
  readonly check: boolean
  /** ADR-0110 step 3: move values to the row owner's keystore key. */
  readonly perUser?: boolean
  readonly ownerIds?: readonly string[]
}

export async function rotateFieldEncryptionKey(
  options: RotateOptions,
  prisma: PrismaClient = new PrismaClient({ adapter: createDatabaseAdapter() }),
  env: NodeJS.ProcessEnv = process.env,
): Promise<{ counts: RotationCount[]; ok: boolean }> {
  const keyStore = options.perUser ? new PrismaUserKeyStore() : undefined
  try {
    const keys = rotationKeys(resolveFieldEncryptionKey(env))
    const userKeyRing = keyStore ? new PerUserFieldKeyRing({ keyStore }) : undefined
    const counts = await rotateFieldEncryption(prismaRotationStore(prisma), keys, {
      check: options.check,
      ...(options.ownerIds ? { ownerIds: options.ownerIds } : {}),
      userKeyRing,
    })
    const ok = counts.every((count) => count.unknownKey === 0 && count.retired === 0)
    return { counts, ok }
  } finally {
    await prisma.$disconnect()
    await keyStore?.onModuleDestroy()
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const check = process.argv.includes('--check')
  const perUser = process.argv.includes('--per-user')
  const ownerArg = process.argv.find((arg) => arg.startsWith('--owner='))?.slice('--owner='.length)
  const ownerIds = ownerArg ? ownerArg.split(',').map((id) => id.trim()).filter((id) => id.length > 0) : undefined
  rotateFieldEncryptionKey({ check, perUser, ...(ownerIds ? { ownerIds } : {}) })
    .then(({ counts, ok }) => {
      for (const c of counts) {
        console.log(`[rotate] ${c.model}: ${c.rows} row(s), ${c.reEncrypted} re-encrypted, ${c.retired} still to move, ${c.unknownKey} under an unknown key, ${c.clearText} clear text`)
      }
      console.log(ok ? '[rotate] every encrypted value is under the target key' : '[rotate] NOT done: values remain under a retired or unknown key')
      if (!ok) process.exitCode = 1
    })
    .catch((error: unknown) => {
      console.error('[rotate] field key rotation failed:', error)
      process.exitCode = 1
    })
}
