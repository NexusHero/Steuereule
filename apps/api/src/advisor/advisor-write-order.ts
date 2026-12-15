/** A changed rental basis invalidates the old statement. Apply the new
 * statement only after all such changes, including in rollback previews.
 * Preserve the order of every other field and the caller's action list. */
export function orderAdvisorWrites<T extends { readonly key: string }>(writes: readonly T[]): T[] {
  const statement = (write: T) => write.key.startsWith('vermietung:') && write.key.endsWith('.depreciationStatement')
  return [...writes].sort((a, b) => Number(statement(a)) - Number(statement(b)))
}
