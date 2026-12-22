type Owner = 'A' | 'B' | 'unassigned'
type Field = { person: string; screen: string; instance: string | null; field: string; taxYear: number; actionId: string; choice?: string; period?: string | null | undefined }
export type ReceiptLink = {
  receiptId: string; confirmed: boolean; screen: string; field: string; instance: string | null; person?: string | undefined
}
interface Source {
  id: string
  holders: readonly string[]
  holderTaxYear: number | null
  assignment: { kind: string; taxYear?: number; proposalYear?: number }
  processing: { state: string; draftsTaxYear?: number | null; reason?: string | null; pending?: number }
  filledFields: readonly Field[]
  pendingFields?: readonly Field[]
  duplicateOf?: { id: string } | null
}
const priority = ['year', 'manual', 'choice', 'target', 'read', 'confirm'] as const
type Reason = typeof priority[number]
type Decision = { kind: Reason; owner: Owner; receipts: string[]; actions: string[] }
const count = () => ({ files: 0, copies: 0, fields: 0, questions: 0, conflicts: 0, confirmations: 0 })
const target = (field: Field) => JSON.stringify([field.person, field.screen, field.instance, field.field])
function person(fields: readonly Field[], doc: Source, year: number): Owner {
  const people = fields.length ? new Set(fields.map(f => f.person)) : new Set(doc.holderTaxYear === year ? doc.holders : [])
  if (people.size === 1 && people.has('B')) return 'B'
  return people.size === 1 && people.has('A') ? 'A' : 'unassigned'
}

function problem(doc: Source, hasFields: boolean): Reason | null {
  const { state, reason, pending } = doc.processing
  if (doc.assignment.kind === 'konflikt' || doc.assignment.kind === 'vorgeschlagen') return 'year'
  if ((!hasFields && state === 'neu') || state === 'nicht_lesbar') return 'read'
  if (reason === 'bankliste' || reason === 'blockiert' || reason === 'betrag_pruefen' || reason === 'abschlag_pruefen') return 'target'
  if (!hasFields && pending) return 'confirm'
  return null
}

function indexSources(relevant: readonly Source[], year:number, originals: Map<string, Set<string>>) {
  // A combined draft is repeated on each original. Group fields from the same
  // set of originals, while preserving separate decisions on different files.
  const proposalSources = new Map<string, Set<string>>()
  for (const doc of relevant) {
    if (doc.duplicateOf) continue
    for (const field of doc.pendingFields ?? []) {
      if (field.taxYear !== year || !field.actionId) continue
      const ids = proposalSources.get(field.actionId) ?? new Set<string>()
      proposalSources.set(field.actionId, ids.add(doc.id))
    }
    for (const field of doc.filledFields) {
      if (field.taxYear !== year) continue
      const key = target(field)
      originals.set(key, (originals.get(key) ?? new Set()).add(doc.id))
    }
  }
  return proposalSources
}

/** @pure-helper One live question per decision. Source names, values, OCR and paths never enter the shared summary. */
export function receiptReview(year: number, sources: readonly Source[], links: readonly ReceiptLink[] = []) {
  const totals = { A: count(), B: count(), unassigned: count() }
  const questions = new Map<string, Decision>()
  const seen = new Set<string>()
  const originals = new Map<string, Set<string>>()
  const scoped = sources.filter(doc => {
    const { taxYear, proposalYear } = doc.assignment
    return (taxYear ?? doc.processing.draftsTaxYear ?? year) === year || proposalYear === year
  })
  const relevant = scoped.map(doc => {
    const filledFields = [...doc.filledFields]
    if (!doc.duplicateOf) for (const link of links) {
      if (link.receiptId !== doc.id) continue
      const { screen, field, instance } = link
      const owner = link.person === 'B' ? 'B' : 'A'
      const ref = { screen, field, instance, person:owner, taxYear:year, actionId:'' }
      if (!filledFields.some(f=>f.taxYear===year && target(f)===target(ref))) filledFields.push(ref)
      if (!link.confirmed) questions.set('linked-'+doc.id+owner, {kind:'confirm',owner,receipts:[doc.id],actions:[]})
    }
    return {...doc,filledFields}
  })
  const proposalSources = indexSources(relevant, year, originals)
  for (const doc of relevant) {
    const pending = (doc.pendingFields ?? []).filter(f => f.taxYear === year)
    const fields = [...doc.filledFields.filter(f => f.taxYear === year), ...pending]
    const owner = person(fields, doc, year)
    if (doc.duplicateOf) { totals[owner].copies++; continue }
    totals[owner].files++
    for (const field of fields) {
      const key = target(field)
      if (!seen.has(key)) totals[person([field], doc, year)].fields++
      seen.add(key)
    }
    const reason = problem(doc, fields.length > 0)
    if (reason) {
      questions.set('doc-' + doc.id, { kind: reason, owner, receipts: [doc.id], actions: [] })
      continue
    }
    for (const field of pending) {
      const previous = originals.get(target(field))
      const kind = field.choice === 'manual' ? 'manual' : field.choice === 'add' || field.choice === 'replace' || previous?.size ? 'choice' : 'confirm'
      const key = JSON.stringify([field.person, field.screen, field.instance, field.period ?? null, kind, kind === 'confirm' ? [...(proposalSources.get(field.actionId) ?? [doc.id])] : field.field])
      const row = questions.get(key) ?? { kind, owner: person([field], doc, year), receipts: [], actions: [] }
      row.receipts = [...new Set([...row.receipts, ...(previous ?? []), doc.id])]
      row.actions = [...new Set([...row.actions, field.actionId])]
      questions.set(key, row)
    }
  }
  const decisions = [...questions.values()].sort((a, b) => priority.indexOf(a.kind) - priority.indexOf(b.kind))
  for (const decision of decisions) {
    const tally = totals[decision.owner]
    tally.questions++
    if (decision.kind === 'confirm') tally.confirmations++
    if (decision.kind === 'choice' || decision.kind === 'manual' || decision.kind === 'year') tally.conflicts++
  }
  return { year, totals, decisions }
}
