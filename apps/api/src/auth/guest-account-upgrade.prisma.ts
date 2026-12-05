import type { PrismaClient } from '@prisma/client'
import type { BetterAuthPlugin } from 'better-auth'
import { createAuthMiddleware } from 'better-auth/api'
import { Logger } from '@nestjs/common'
import { withSystemDatabaseAccess } from '../common/database-identity.js'
import { joinTransaction } from '../prisma/transaction.js'
import { moveOwnedRows, type OwnedRowDelegate } from '../prisma/owned-row-move.js'
import { delegateName, entriesWhere, type PersonalDataEntry } from '../personal-data/personal-data-registry.js'
import { shadowIdOf } from '../common/person-ids.js'
import { resolveGuestSessionSecret, verifyGuestSession } from './guest-session.js'
import { GUEST_SESSION_COOKIE } from './user-context.guard.js'
import type { PreparedReceiptMove, StoragePort } from '../storage/storage.port.js'

type TransactionClient = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0]

interface MovableTable extends OwnedRowDelegate {
  count(args: { where: Record<string, unknown> }): Promise<number>
}

/**
 * The part of the StoragePort the takeover uses (ADR-0123 §4): re-encrypt a guest's file for the account into a new
 * object before the transaction, switch its row inside it, discard the object no row names after the commit.
 */
export type ReceiptFileMover = Pick<StoragePort, 'prepareMove' | 'commitMove' | 'discardObjects'>

const table = (tx: TransactionClient, entry: PersonalDataEntry): MovableTable =>
  (tx as unknown as Record<string, MovableTable>)[delegateName(entry.model)]!

/** Whether everything the guest owned is with the account now; `false` means a retry has work left. */
export interface TakeoverResult {
  readonly complete: boolean
  /** Receipts that stayed with the guest, row and file, because the file could not be stored for the account. */
  readonly receiptsLeftBehind: readonly string[]
}

/**
 * REQ-006 / API-20: the first confirmed sign-in takes the guest's data into the account. Which tables move,
 * and how, comes from `personal-data-registry.ts` (`takeover`): every table a guest can write moves. Years
 * the account already has data for stay untouched and expire with the guest (ADR-0109 sweep).
 *
 * The tables move in one transaction. Each receipt then moves in a transaction of its own, row and file
 * together: a receipt is never the account's while its bytes are still encrypted for the guest. One whose
 * file cannot be stored for the account stays with the guest as a whole and is named in the result; running
 * the takeover again moves what is left.
 */
export async function upgradeGuestToAccount(
  prisma: PrismaClient,
  guestUserId: string,
  accountUserId: string,
  files?: ReceiptFileMover,
): Promise<TakeoverResult> {
  if (guestUserId === accountUserId) return { complete: true, receiptsLeftBehind: [] }
  // The guest's rows and the account's in one transaction: a path across two ids (P11).
  return withSystemDatabaseAccess('guest-takeover', async () => {
    await moveGuestTables(prisma, guestUserId, accountUserId)
    const receiptsLeftBehind = await moveGuestReceipts(prisma, guestUserId, accountUserId, files)
    return { complete: receiptsLeftBehind.length === 0, receiptsLeftBehind }
  })
}

async function moveGuestTables(prisma: PrismaClient, guestUserId: string, accountUserId: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const from = { userId: guestUserId }
    const to = { userId: accountUserId }

    // The guest's years the account has no interview and no tax year for.
    const [guestAnswers, guestTaxYears] = await Promise.all([
      tx.interviewAnswer.findMany({ where: from, select: { taxYear: true }, distinct: ['taxYear'] }),
      tx.taxYear.findMany({ where: from, select: { taxYear: true } }),
    ])
    const years = [...new Set([...guestAnswers, ...guestTaxYears].map(({ taxYear }) => taxYear))]
    const [accountAnswers, accountTaxYears] = await Promise.all([
      tx.interviewAnswer.findMany({ where: { ...to, taxYear: { in: years } }, select: { taxYear: true }, distinct: ['taxYear'] }),
      tx.taxYear.findMany({ where: { ...to, taxYear: { in: years } }, select: { taxYear: true } }),
    ])
    const taken = new Set([...accountAnswers, ...accountTaxYears].map(({ taxYear }) => taxYear))
    const movable = years.filter((taxYear) => !taken.has(taxYear))

    const moved = new Set<string>()
    for (const entry of entriesWhere((e) => e.takeover.kind !== 'accountOnly' && e.takeover.kind !== 'none')) {
      const treatment = entry.takeover
      let count = 0
      // Every move re-keys the encrypted columns for the account (ADR-0110): the guest's key is destroyed by
      // the guest sweep, and values left under it would be lost with it.
      const move = (where: Record<string, unknown>, toUserId: string) => moveOwnedRows(table(tx, entry), entry.model, where, toUserId)
      if (treatment.kind === 'moveAll') {
        count = await move(from, to.userId)
      } else if (treatment.kind === 'moveYears') {
        if (movable.length > 0) count = await move({ ...from, taxYear: { in: movable } }, to.userId)
      } else if (treatment.kind === 'moveIfAbsent') {
        if ((await table(tx, entry).count({ where: to })) === 0) count = await move(from, to.userId)
      } else if (treatment.kind === 'step' && treatment.step === 'coupling') {
        // The interview may have set up a joint return for the guest (UX review H3): it moves with its year,
        // its placeholder spouse renamed to the account's shadow id.
        const links = await tx.taxYearLink.findMany({ where: { personAUserId: guestUserId, taxYear: { in: movable } } })
        for (const link of links) {
          const placeholder = link.personBUserId === shadowIdOf(guestUserId, link.taxYear)
          await tx.taxYearLink.update({
            where: { id: link.id },
            data: { personAUserId: accountUserId, personBUserId: placeholder ? shadowIdOf(accountUserId, link.taxYear) : link.personBUserId },
          })
        }
        count = links.length
      }
      if (count > 0) moved.add(entry.model)
    }
    // What the guest recorded for Person B lives under the guest's shadow id of the year (`spouse_<guest>_<year>`):
    // it moves to the account's shadow id of the same year, or the renamed coupling above would point at nothing
    // and the guest sweep would erase B's answers.
    for (const taxYear of movable) {
      const fromShadow = { userId: shadowIdOf(guestUserId, taxYear) }
      const toShadow = { userId: shadowIdOf(accountUserId, taxYear) }
      for (const entry of entriesWhere((e) => e.tie === 'userId' && (e.takeover.kind === 'moveAll' || e.takeover.kind === 'moveYears' || e.takeover.kind === 'moveIfAbsent'))) {
        if (entry.takeover.kind === 'moveIfAbsent' && (await table(tx, entry).count({ where: toShadow })) > 0) continue
        await moveOwnedRows(table(tx, entry), entry.model, fromShadow, toShadow.userId)
      }
    }
    // What moved is a write to the account's data (REQ-004).
    if (moved.has('Profile')) await tx.taxDataAccessLog.create({ data: { userId: accountUserId, action: 'WRITE', resource: 'profile' } })
    if (moved.has('InterviewAnswer')) await tx.taxDataAccessLog.create({ data: { userId: accountUserId, action: 'WRITE', resource: 'interview' } })
  })
}

/**
 * Registry step `receipts` (Receipt and ReceiptFile). The file's bytes are bound to their owner by the key and
 * the AAD (ADR-0059), so they are decrypted under the guest's key and stored again under the account's, into a
 * new object, before the transaction (ADR-0123 §4): no bucket request holds a database transaction open. Inside
 * it the file's row is switched to that object, only if it still names the object that was read, together with
 * the receipt's row. After the commit the object no row names any more is discarded: the guest's when the switch
 * went through, the prepared one when another takeover running at the same time was first. A rollback leaves the
 * prepared object to the orphan sweep and the account's key in the keystore database, both harmless.
 */
async function moveGuestReceipts(prisma: PrismaClient, guestUserId: string, accountUserId: string, files?: ReceiptFileMover): Promise<string[]> {
  const receiptIds = (await prisma.receipt.findMany({ where: { userId: guestUserId }, select: { id: true }, orderBy: { id: 'asc' } })).map((receipt) => receipt.id)
  const leftBehind: string[] = []
  let moved = 0
  for (const receiptId of receiptIds) {
    try {
      const prepared: PreparedReceiptMove | null = files ? await files.prepareMove(guestUserId, accountUserId, receiptId) : null
      const switched = await prisma.$transaction((tx) =>
        joinTransaction(tx, async () => {
          const fileSwitched = files !== undefined && prepared !== null ? await files.commitMove(prepared) : false
          await moveOwnedRows(tx.receipt as unknown as OwnedRowDelegate, 'Receipt', { id: receiptId, userId: guestUserId }, accountUserId)
          return fileSwitched
        }),
      )
      if (files !== undefined && prepared !== null) await files.discardObjects([switched ? prepared.fromObjectKey : prepared.toObjectKey])
      moved += 1
    } catch {
      leftBehind.push(receiptId)
    }
  }
  if (moved > 0) await prisma.taxDataAccessLog.create({ data: { userId: accountUserId, action: 'WRITE', resource: 'beleg' } })
  return leftBehind
}

/**
 * The takeover as a better-auth plugin, listed after every other plugin. It runs in the after-hook of every
 * endpoint and acts when the request ends with an established session (`ctx.context.newSession`): password,
 * passkey, social callback, and the second-factor verification alike.
 *
 * It is not bound to the session row's creation (`databaseHooks.session.create.after`) on purpose: the two-factor
 * plugin creates the session on a correct password, then deletes it and asks for the code, and a takeover bound to
 * the creation moved the data of a guest cookie into an account for someone who knew only the password (audit
 * 2026-12-02). The two-factor hook, listed before this one, leaves `newSession` null while the challenge is open,
 * so nothing moves until the second factor is given. A session that does not come through `setSessionCookie`
 * (the device flow's `/device/token` answers a desktop that holds no guest cookie) takes nothing over, as it did not
 * carry a guest cookie before either.
 */
export function guestAccountUpgradePlugin(
  prisma: PrismaClient,
  files?: ReceiptFileMover,
  onIncomplete: (result: TakeoverResult) => void = reportIncompleteTakeover,
): BetterAuthPlugin {
  const takeOver = createGuestTakeoverStep(prisma, files, onIncomplete)
  return {
    id: 'guest-account-upgrade',
    hooks: {
      after: [{ matcher: () => true, handler: createAuthMiddleware(async (ctx) => takeOver(ctx.context.newSession?.user.id, ctx)) }],
    },
  }
}

/** The cookie access the takeover needs from an endpoint context. */
export interface GuestCookieContext {
  getCookie(name: string): string | null | undefined
  setCookie(name: string, value: string, options: { maxAge: number; path: string }): void
}

/** The takeover for the account a request has just established (`undefined`: none, nothing happens). */
export function createGuestTakeoverStep(
  prisma: PrismaClient,
  files: ReceiptFileMover | undefined,
  onIncomplete: (result: TakeoverResult) => void,
): (accountUserId: string | undefined, ctx: GuestCookieContext) => Promise<void> {
  return async (accountUserId, ctx) => {
    if (!accountUserId) return
    const guestToken = ctx.getCookie(GUEST_SESSION_COOKIE)
    if (!guestToken) return
    const guestUserId = verifyGuestSession(guestToken, resolveGuestSessionSecret())
    if (!guestUserId) return

    const result = await upgradeGuestToAccount(prisma, guestUserId, accountUserId, files)
    if (!result.complete) {
      // The guest cookie stays: the next sign-in runs the takeover again and moves what is left. Until then
      // those receipts are the guest's, row and file, and the guest clock keeps them.
      onIncomplete(result)
      return
    }
    ctx.setCookie(GUEST_SESSION_COOKIE, '', { maxAge: 0, path: '/' })
  }
}

const logger = new Logger('GuestAccountUpgrade')

/** Counts only: receipt ids are not personal data, but nothing more than the number is needed to alert on. */
function reportIncompleteTakeover(result: TakeoverResult): void {
  logger.error(`Guest takeover incomplete: ${result.receiptsLeftBehind.length} receipt(s) stayed with the guest and will be retried at the next sign-in.`)
}
