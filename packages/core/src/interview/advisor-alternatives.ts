// Drafts that exclude each other: two ways to fill the same thing, of which the user picks one.
// Two drafts are alternatives when they share an explicit `alternativeGroup` (the two paths of a
// comparison) or when they write the same field of the same person and record. Applying them
// together would let the second silently overwrite the first, or count one fact twice.
import type { AdvisorActionProposal } from './advisor-types'

type DraftTarget = Pick<AdvisorActionProposal, 'screen' | 'field' | 'instance' | 'person' | 'alternativeGroup'> & {
  readonly companionFields?: Readonly<Record<string, string | number>> | undefined
  readonly newValue?: string | number | undefined
}

/** The key under which drafts exclude each other: the explicit group, or else the field they write. */
export function alternativeKeyOf(draft: Omit<DraftTarget, 'companionFields' | 'newValue'>): string {
  if (draft.alternativeGroup !== undefined && draft.alternativeGroup !== '') return `group:${draft.alternativeGroup}`
  return `field:${draft.person ?? 'A'}|${draft.screen}|${draft.field}|${draft.instance ?? ''}`
}

/** Both paths of a comparison carry one group, also when the stored proposal predates the field. */
type GroupMember = Pick<AdvisorActionProposal, 'alternativeGroup' | 'actionId'>
export function withTwoPathsGroup<T extends { safePath: GroupMember; maxPath: GroupMember }>(twoPaths: T): T {
  const group = twoPaths.safePath.alternativeGroup ?? twoPaths.maxPath.alternativeGroup ?? twoPaths.safePath.actionId
  return {
    ...twoPaths,
    safePath: { ...twoPaths.safePath, alternativeGroup: group },
    maxPath: { ...twoPaths.maxPath, alternativeGroup: group },
  }
}

function fieldKey(draft: DraftTarget, field: string) {
  return `field:${draft.person ?? 'A'}|${draft.screen}|${field}|${draft.instance ?? ''}`
}

function incompatibleWrites(a: DraftTarget, b: DraftTarget) {
  if (a.screen !== b.screen || (a.person ?? 'A') !== (b.person ?? 'A') || a.instance !== b.instance) return false
  if (a.field === b.field) return true
  const left = { ...a.companionFields, [a.field]: a.newValue }
  const right = { ...b.companionFields, [b.field]: b.newValue }
  return Object.keys(left).some(key => Object.hasOwn(right, key) && left[key] !== right[key])
}

/** Groups of two or more drafts in the list that exclude each other; empty when all may go together. */
export function conflictingAlternatives<T extends DraftTarget>(drafts: readonly T[]): readonly (readonly T[])[] {
  const byKey = new Map<string, T[]>()
  for (const draft of drafts) {
    const primary = fieldKey(draft, draft.field)
    const explicit = alternativeKeyOf(draft)
    byKey.set(explicit, [...(byKey.get(explicit) ?? []), draft])
    if (explicit !== primary) byKey.set(primary, [...(byKey.get(primary) ?? []), draft])
  }
  const groups = [...byKey.values()].filter((group, i, all) =>
    group.length > 1 && !all.slice(0, i).some(other => group.every(d => other.includes(d))))
  for (const [index, a] of drafts.entries()) {
    for (const b of drafts.slice(index + 1)) {
      if (incompatibleWrites(a, b) && !groups.some(group => group.includes(a) && group.includes(b))) groups.push([a, b])
    }
  }
  return groups
}

/** The drafts left once `chosen` is applied: its alternatives drop out, everything else stays. */
export function withoutAlternativesOf<T extends DraftTarget & Pick<AdvisorActionProposal, 'actionId'>>(
  drafts: readonly T[],
  chosen: T,
): readonly T[] {
  return drafts.filter((draft) => draft.actionId !== chosen.actionId && !excludeEachOther(chosen, draft))
}

export function excludeEachOther(a: DraftTarget, b: DraftTarget): boolean {
  return alternativeKeyOf(a) === alternativeKeyOf(b) || incompatibleWrites(a, b)
}

type Choice = Pick<AdvisorActionProposal, 'status' | 'supersededBy' | 'undoneAt'>

/** A draft can conflict with several compatible choices. Keep all blockers until the last undo. */
export function excludeByChoice<T extends Choice>(draft: T, ids: readonly string[]): T {
  if (!ids.length || !(draft.status === 'pending' || draft.status === 'undone' || (draft.status === 'superseded' && draft.supersededBy?.length))) return draft
  return { ...draft, status: 'superseded', supersededBy: [...new Set([...(draft.supersededBy ?? []), ...ids])] }
}

export function afterChoiceUndo<T extends Choice>(draft: T, id: string): T {
  if (draft.status !== 'superseded' || !draft.supersededBy?.includes(id)) return draft
  const remaining = draft.supersededBy.filter(blocker => blocker !== id)
  if (remaining.length) return { ...draft, supersededBy: remaining }
  const { supersededBy: _cleared, ...rest } = draft
  return { ...rest, status: draft.undoneAt ? 'undone' : 'pending' } as T
}
