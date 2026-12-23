import { zuPutDto, type MasterDataDraft } from '../../household/masterDataMapping'

// Consent belongs to a specific religion. Likewise never combine a bank account,
// street number or marital status with the other editor's related fields.
const groups = {
  geburtsdatum: ['geburtsdatum'],
  strasse: ['strasse', 'hausnummer', 'hausnummerZusatz', 'plz', 'wohnort'],
  beruf: ['beruf'],
  religion: ['religion', 'religionConsent'],
  familienstand: ['familienstand', 'familienstandSeit'],
  iban: ['iban', 'kontoinhaber'],
  finanzamt: ['finanzamt'],
  telefon: ['telefon'],
} as const satisfies Record<string, readonly (keyof MasterDataDraft)[]>

type Group = keyof typeof groups
export type Comparison = {
  draft: MasterDataDraft
  remote: MasterDataDraft
  version: string
  disputed: Group[]
}

function copyGroup(target: MasterDataDraft, source: MasterDataDraft, group: Group) {
  function copy<K extends keyof MasterDataDraft>(key: K) {
    target[key] = source[key]
  }
  for (const key of groups[group]) copy(key)
}

export function compareDraft(base: MasterDataDraft, local: MasterDataDraft, remote: MasterDataDraft, version: string): Comparison {
  // Compare what the API receives, but retain the user's spelling in the draft.
  const before = zuPutDto(base)
  const mine = zuPutDto(local)
  const saved = zuPutDto(remote)
  const draft = { ...local }
  const disputed: Group[] = []
  for (const group of Object.keys(groups) as Group[]) {
    const same = (a: typeof before, b: typeof before) => groups[group].every(key => a[key] === b[key])
    if (same(mine, before)) copyGroup(draft, remote, group)
    else if (!same(saved, before) && !same(mine, saved)) disputed.push(group)
  }
  return { draft, remote, version, disputed }
}

export function decide(comparison: Comparison, source: 'local' | 'remote'): Comparison {
  const [first, ...disputed] = comparison.disputed
  const draft = { ...comparison.draft }
  if (first && source === 'remote') copyGroup(draft, comparison.remote, first)
  return { ...comparison, draft, disputed }
}

export function fieldsOf(group: Group) {
  return groups[group]
}
