import { Inject, Injectable } from '@nestjs/common'
import { systemDatabaseClient } from '../common/database-identity.js'
import { personIds } from '../common/person-ids.js'
import { USER_KEY_STORE, type UserKeyStore } from '../keystore/user-key-store.js'
import { ENCRYPTED_PRISMA, type EncryptedPrismaClient } from '../prisma/encrypted-prisma.provider.js'
import { STORAGE_PORT, type StoragePort } from '../storage/storage.port.js'
import type { AccountDeletionRepository, DeleteAccountResult } from './account-deletion.repository.js'
import { KEY_KEEPING_HOLD_RESOURCES, keepsKey } from './key-keeping-holds.prisma.js'
import { AccountVerifiedMeanwhileError, deleteAccountTransaction, householdPersonsOfDeletion, type TransactionDeletionResult } from './delete-account-transaction.prisma.js'

@Injectable()
export class PrismaAccountDeletionRepository implements AccountDeletionRepository {
  private readonly prisma: EncryptedPrismaClient

  constructor(
    @Inject(ENCRYPTED_PRISMA) prisma: EncryptedPrismaClient,
    @Inject(USER_KEY_STORE) private readonly keys: UserKeyStore,
    @Inject(STORAGE_PORT) private readonly files: Pick<StoragePort, 'discardObjects'>,
  ) {
    // An erasure crosses rows of other ids (tombstones, both sides of a coupling, held rows): a system path (P11).
    this.prisma = systemDatabaseClient(prisma, 'account-deletion')
  }

  async deleteAccount(userId: string, now: Date = new Date()): Promise<DeleteAccountResult> {
    // Crypto-shredding (ADR-0059, ADR-0110, Art. 17 DSGVO): the user's DEK lives in the keystore
    // database, so it cannot join the tax-data transaction. It is destroyed FIRST: should the
    // transaction below fail, both the receipt files and every per-user field-encrypted column
    // (`v2.aesgcm256…`, ADR-0110) are already unreadable in the database and in backups, and a retry
    // finishes the row deletion — never the reverse (rows gone, key alive, backups decryptable). A
    // legal hold whose rows only this key opens keeps it (`KEY_KEEPING_HOLD_RESOURCES`): the held data must
    // stay readable, and the sweep that ends the hold runs this deletion again. Field values still
    // under the global key (`v1`, before the ADR-0110 backfill) are only removed with their rows, so a backup
    // taken before the deletion opens them until it expires.
    // Holds on the rows kept under the person's shadow ids count too: those rows are encrypted under the same key.
    const dataHeld =
      (await this.prisma.legalHold.count({ where: { userId: { in: personIds(userId, now) }, resource: { in: [...KEY_KEEPING_HOLD_RESOURCES] }, holdUntil: { gt: now } } })) > 0
    let knownEmail: string | null | undefined
    if (!dataHeld) {
      // Read while the key exists: the transaction deletes the user's verification tokens by address, and a
      // per-user (`v2`) address cannot be decrypted once the key is gone. A retry after a failed run finds
      // the key already destroyed; its tokens then expire on their own.
      knownEmail = await this.prisma.user
        ?.findUnique({ where: { id: userId }, select: { email: true } })
        .then((row) => row?.email ?? null)
        .catch(() => null)
      await this.keys.destroy(userId)
      // ADR-0062: every household person has an own key; destroying it shreds their facts — the person's
      // household, and the copies of the person's own facts in a partner's household (API-23).
      const persons = await this.prisma.householdPerson.findMany({ where: householdPersonsOfDeletion(userId), select: { id: true } })
      for (const person of persons) await this.keys.destroy(`household-person:${person.id}`)
    }
    return this.releaseObjects(await deleteAccountTransaction(this.prisma, userId, {}, now, knownEmail))
  }

  /**
   * The bucket shares no transaction with the rows (ADR-0123): the objects of the receipt files the transaction
   * deleted go once it has committed. One that fails stays for the orphan sweep, unreadable without its row and key.
   */
  private async releaseObjects({ releasedObjectKeys, ...result }: TransactionDeletionResult): Promise<DeleteAccountResult> {
    await this.files.discardObjects(releasedObjectKeys)
    return result
  }

  async deleteUnverifiedAccount(userId: string): Promise<DeleteAccountResult | null> {
    const persons = await this.prisma.householdPerson.findMany({ where: householdPersonsOfDeletion(userId), select: { id: true } })
    let result: DeleteAccountResult
    try {
      result = await this.releaseObjects(await deleteAccountTransaction(this.prisma, userId, { onlyIfUnverified: true }))
    } catch (error) {
      if (error instanceof AccountVerifiedMeanwhileError) return null
      throw error
    }
    if (!result.legalHolds.some(keepsKey)) {
      await this.keys.destroy(userId)
      for (const person of persons) await this.keys.destroy(`household-person:${person.id}`)
    }
    return result
  }
}
