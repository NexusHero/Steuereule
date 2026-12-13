import { assignmentFromData, receiptFolderOfKind } from '@steuereule/core'
import type { StoredContentKey } from '../storage/storage.port.js'
import type { ReceiptDraftRecord } from './document-staging.port.js'
import type { ReceiptCountsDto, ReceiptProposalDto } from './dto/receipt-response.dto.js'
import type { ReceiptFacts } from './receipt.repository.js'
import { originalsByContent, processingOf } from './receipt-state.js'

/** What the inbox shows beside the page, counted over every Beleg (the screen counted over the whole list before). */
function countsOf(facts: readonly ReceiptFacts[], drafts: ReadonlyMap<string, ReceiptDraftRecord[]>): ReceiptCountsDto {
  const folders = { einkuenfte: 0, vorsorge: 0, bescheide: 0, weitere: 0 }
  const proposals: ReceiptProposalDto[] = []
  let open = 0
  let unassigned = 0
  for (const fact of facts) {
    folders[receiptFolderOfKind(fact.kind)] += 1
    if (processingOf(fact, drafts.get(fact.id) ?? []).open) open += 1
    const assignment = assignmentFromData(fact)
    if (assignment.kind !== 'zugeordnet') unassigned += 1
    if (assignment.kind === 'vorgeschlagen') proposals.push({ id: fact.id, taxYear: assignment.proposal.taxYear })
  }
  return { total: facts.length, open, unassigned, folders, proposals }
}

// Keep IDs and aggregate counts only. Names, draft values and content keys stay request-local.
export function indexReceipts(facts: ReceiptFacts[], keys: StoredContentKey[], drafts: Map<string, ReceiptDraftRecord[]>) {
  const originals = new Map<string, { id: string }>()
  for (const [id, original] of originalsByContent(facts, keys)) originals.set(id, { id: original.id })
  const messages = new Map<string, string[]>()
  let weight = facts.length
  for (const [id, group] of drafts) {
    const ids = group.flatMap(d => d.messageId ?? [])
    if (ids.length !== group.length) weight = Infinity // A provider without message IDs must use a fresh read.
    messages.set(id, ids)
    weight += ids.length
  }
  return { counts: countsOf(facts, drafts), originals, messages, weight }
}

type Index = ReturnType<typeof indexReceipts>
const MAX_INDEX_ENTRIES = 50_000
const MAX_ACCOUNTS = 128
const TTL_MS = 120_000

// Only continuation requests reuse the index. A first page always reads current data.
// A worker must compare its entry with the committed database revision on every continuation.
export class ReceiptPageIndex {
  private readonly entries = new Map<string, { revision: string; index: Index; timer: NodeJS.Timeout; expires: number }>()
  private weight = 0
  private readonly pending = new Map<string, symbol>()

  get(userId: string, revision: string | null) {
    const entry = this.entries.get(userId)
    if (entry && revision === entry.revision && entry.expires > Date.now()) return entry.index
    this.clear(userId)
    return undefined
  }

  clear(userId: string) {
    this.pending.delete(userId)
    const entry = this.entries.get(userId)
    if (!entry) return
    clearTimeout(entry.timer)
    this.weight -= entry.index.weight
    this.entries.delete(userId)
  }

  // A later first page or a write revokes the right to publish this read.
  begin(userId: string, revision: string | null) {
    this.clear(userId)
    const ticket = Symbol()
    this.pending.set(userId, ticket)
    return {
      publish: (index: Index) => {
        if (revision && this.pending.get(userId) === ticket) this.put(userId, revision, index)
      },
      finish: () => {
        if (this.pending.get(userId) === ticket) this.pending.delete(userId)
      },
    }
  }

  private put(userId: string, revision: string, index: Index) {
    this.clear(userId)
    if (index.weight > MAX_INDEX_ENTRIES) return
    while (this.entries.size >= MAX_ACCOUNTS || this.weight + index.weight > MAX_INDEX_ENTRIES) {
      this.clear(this.entries.keys().next().value!)
    }
    const timer = setTimeout(() => this.clear(userId), TTL_MS).unref()
    this.entries.set(userId, { revision, index, timer, expires: Date.now() + TTL_MS })
    this.weight += index.weight
  }
}
