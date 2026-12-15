import {
  decomposeProvenanceKey, fieldUnit, exactCentsFromText, exactRappenFromText, majorText,
  type MarkedValue, type Marking,
} from '@steuereule/core'

export function markedUnit(key: string) {
  const { screen, field } = decomposeProvenanceKey(key)
  return fieldUnit(screen, field)
}

/** A form or an older undo snapshot carries field text. Never infer a currency from the text. */
export function markedValue(key: string, value: MarkedValue): MarkedValue {
  if (typeof value !== 'string' || value === 'spaeter' || value === 'unklar') return value
  const unit = markedUnit(key)
  if (unit === 'cent') return exactCentsFromText(value)
  if (unit === 'rappen') return exactRappenFromText(value)
  return value
}

export const markedText = (value: MarkedValue) => typeof value === 'number' ? majorText(value) : value

export function markedProposal(key: string, proposal: Marking['proposal']) {
  return proposal && { ...proposal, value: markedValue(key, proposal.value) }
}

export function snapshotProposal(proposal: Marking['proposal']) {
  return proposal && { ...proposal, value: markedText(proposal.value) }
}
