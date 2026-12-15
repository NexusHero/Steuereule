import {
  type AdvisorActionProposal, type AdvisorAnswerNotice, type AdvisorMessageMeta, type AdvisorTwoPathsProposal,
  type AdvisorUndoEntry, type Cents, type MarkedValue, taxWire,
} from '@steuereule/core'

type Value = NonNullable<MarkedValue>
export type StoredUndo = Omit<AdvisorUndoEntry, 'previousValue' | 'appliedValue' | 'clearedStatement'> & {
  readonly previousValue: MarkedValue
  readonly appliedValue: MarkedValue
  readonly clearedStatement?: {
    readonly basis?: readonly MarkedValue[]
    readonly previousValue: MarkedValue
    readonly previousMarking: AdvisorUndoEntry['previousMarking']
  }
}

export type StoredDraft = Omit<AdvisorActionProposal, 'companionFields' | 'companionExpectedValues' | 'undoSnapshot' |
  'previousValue' | 'expectedPreviousValue' | 'newValue' | 'beforeRefundEur' | 'afterRefundEur' | 'deltaEur' | 'calculation'> & {
  /** Formatted card labels are text. A raw monetary baseline is always a count. */
  readonly previousValue: MarkedValue
  readonly newValue: Value
  readonly expectedPreviousValue?: MarkedValue | undefined
  readonly companionFields?: Readonly<Record<string, Value>> | undefined
  readonly companionExpectedValues?: Readonly<Record<string, MarkedValue>> | undefined
  readonly undoSnapshot?: readonly StoredUndo[] | undefined
  readonly beforeRefundEur: Cents
  readonly afterRefundEur: Cents
  readonly deltaEur: Cents
  readonly calculation?: readonly { readonly line: string; readonly amount: Cents }[] | undefined
}

export type StoredPaths = Omit<AdvisorTwoPathsProposal, 'safePath' | 'maxPath'> & {
  readonly safePath: StoredDraft
  readonly maxPath: StoredDraft & { readonly evidenceHint: string }
}
export type StoredNotice = Omit<AdvisorAnswerNotice, 'amounts'> & { readonly amounts?: readonly Cents[] | undefined }
export type StoredMeta = Omit<AdvisorMessageMeta, 'action' | 'actions' | 'twoPaths' | 'notices'> & {
  readonly action?: StoredDraft | undefined
  readonly actions?: readonly StoredDraft[] | undefined
  readonly twoPaths?: StoredPaths | undefined
  readonly notices?: readonly StoredNotice[] | undefined
}

/** Use the same field catalogue and DTO annotations as the public chat contract. */
export function readMeta(meta: unknown, tagged = false): StoredMeta {
  return taxWire.readAdvisorMeta(meta, tagged) as StoredMeta
}

export function writeMeta(meta: StoredMeta, tagged: boolean): unknown {
  return taxWire.writeAdvisorMeta(meta, tagged)
}

export function storedUndo(entries: readonly AdvisorUndoEntry[]): readonly StoredUndo[] {
  return readMeta({ action: { undoSnapshot: entries } }).action!.undoSnapshot!
}

/** Existing display and model representations use the app's public form format. */
export function displayMeta(meta: StoredMeta): AdvisorMessageMeta {
  return writeMeta(meta, false) as AdvisorMessageMeta
}

export function displayDraft(action: StoredDraft): AdvisorActionProposal {
  return displayMeta({ action }).action!
}
