import { PERSONAL_DATA_REGISTRY } from '../personal-data/personal-data-registry.js'
import { encryptedFieldsOf } from '../prisma/owned-row-move.js'

/**
 * The `LegalHold.resource` values under which an account deletion must keep the person's key (ADR-0059,
 * ADR-0110): the rows such a hold keeps are only readable with it.
 *
 * - The operator's category holds on tax data and on the profile keep receipt files (encrypted under the key
 *   itself) and field-encrypted columns.
 * - A row hold keeps the key when its table has a field-encrypted column: a submitted `FilingVersion` is held
 *   for § 169, § 170 AO and its positions are encrypted. A row hold on a table without one (`Unlock`, the
 *   payment record) leaves the key free to be destroyed.
 *
 * Read from the registry and the schema, so a table that gains a row hold or an encrypted column is covered
 * without a second list to keep in step. The key goes when the last such hold has ended: the lifecycle sweep
 * runs the deletion again (`sweepEndedLegalHolds`).
 */
export const KEY_KEEPING_HOLD_RESOURCES: readonly string[] = [
  'taxData',
  'profile',
  ...PERSONAL_DATA_REGISTRY.filter((entry) => entry.hold === 'row' && entry.holdResource !== undefined && encryptedFieldsOf(entry.model).length > 0).map(
    (entry) => entry.holdResource!,
  ),
]

export function keepsKey(hold: { readonly resource: string }): boolean {
  return KEY_KEEPING_HOLD_RESOURCES.includes(hold.resource)
}
