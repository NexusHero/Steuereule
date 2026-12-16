import { analyseDMMF } from 'prisma-field-encryption/dist/dmmf.js'
import { SCHEMA_MODEL } from './schema-model.js'

/**
 * Moving rows to another owner (guest → account, Person B's shadow → B's account) without leaving their
 * encrypted columns bound to the old owner's key (ADR-0110). A per-user ciphertext names the key it was written
 * under; an `updateMany` that only changes `userId` would leave the values under the old owner's key, and when
 * that key is destroyed (the guest sweep, the old owner's account deletion) the moved data could no longer be
 * read. So each row of a model with encrypted columns is read through the encrypting client (decrypted with the
 * old owner's key) and written back with the new `userId`, which encrypts it under the new owner's key.
 *
 * The book's append-only tables are moved as before: their triggers forbid rewriting the encrypted columns
 * outside a key rotation, and guests cannot keep a book (the business routes require an account).
 */
const APPEND_ONLY_MODELS: ReadonlySet<string> = new Set(['JournalEntry', 'JournalLine', 'LedgerLogRecord'])

const ANALYSIS = analyseDMMF(SCHEMA_MODEL as never)

export function encryptedFieldsOf(model: string): string[] {
  return Object.entries(ANALYSIS[model]?.fields ?? {})
    .filter(([, config]) => config.encrypt)
    .map(([field]) => field)
}

function idFieldOf(model: string): string {
  const ids = SCHEMA_MODEL.datamodel.models.find((m) => m.name === model)?.fields.filter((field) => field.isId) ?? []
  if (ids.length !== 1) throw new Error(`${model} has no single id field to move its rows by.`)
  return ids[0]!.name
}

export interface OwnedRowDelegate {
  updateMany(args: { where: Record<string, unknown>; data: { userId: string } }): Promise<{ count: number }>
  findMany(args: { where: Record<string, unknown>; select: Record<string, true> }): Promise<Record<string, unknown>[]>
  update(args: { where: Record<string, unknown>; data: Record<string, unknown> }): Promise<unknown>
}

/** Moves the rows `where` selects to `toUserId`, re-keying their encrypted columns. Returns how many moved. */
export async function moveOwnedRows(delegate: OwnedRowDelegate, model: string, where: Record<string, unknown>, toUserId: string): Promise<number> {
  const fields = encryptedFieldsOf(model)
  if (fields.length === 0 || APPEND_ONLY_MODELS.has(model)) {
    return (await delegate.updateMany({ where, data: { userId: toUserId } })).count
  }
  const id = idFieldOf(model)
  // Re-keying a guest's answers is not an edit. Prisma otherwise stamps the
  // rows in transfer order and makes the cockpit's last question arbitrary.
  const transfer = model === 'InterviewAnswer' ? [...fields, 'updatedAt'] : fields
  const rows = await delegate.findMany({ where, select: Object.fromEntries([id, ...transfer].map((field) => [field, true as const])) })
  for (const row of rows) {
    const values = Object.fromEntries(transfer.map((field) => [field, row[field] ?? null]))
    await delegate.update({ where: { [id]: row[id] }, data: { ...values, userId: toUserId } })
  }
  return rows.length
}
