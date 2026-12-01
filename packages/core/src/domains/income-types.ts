import type { Answers, InterviewOptions } from './answers'

export type IncomeType =
  | 'Nichtselbstständig'
  | 'Gewerbe'
  | 'Vermietung'
  | 'Kapital'
  | 'Rente'
  | 'Grenzgänger'
export const INCOME_TYPES: readonly IncomeType[] = [
  'Nichtselbstständig',
  'Gewerbe',
  'Vermietung',
  'Kapital',
  'Rente',
  'Grenzgänger',
]

export function isIncomeType(value: string): value is IncomeType {
  return (INCOME_TYPES as readonly string[]).includes(value)
}

export function incomeTypesFromAnswers(answers: Answers): readonly IncomeType[] {
  const declared = new Set<IncomeType>()

  switch (answers.job) {
    case 'Angestellt':
      declared.add('Nichtselbstständig')
      break
    case 'Selbstständig':
      declared.add('Gewerbe')
      break
    case 'Beides':
      declared.add('Nichtselbstständig')
      declared.add('Gewerbe')
      break
    case 'Rente':
      declared.add('Rente')
      break
  }

  if (answers.ausland === 'Ja, in die Schweiz') declared.add('Grenzgänger')

  switch (answers.einkuenfte) {
    case 'Kapitalerträge':
      declared.add('Kapital')
      break
    case 'Vermietung':
      declared.add('Vermietung')
      break
    case 'Beides':
      declared.add('Kapital')
      declared.add('Vermietung')
      break
  }

  return INCOME_TYPES.filter((kind) => declared.has(kind))
}

/**
 * The declared Einkunftsarten the app cannot handle. `Gewerbe` stands for all self-employment
 * (Freiberuf and Gewerbe alike, ADR-0101 §1): gated unless the self-employment switch is on.
 */
export function gatedIncomeTypes(answers: Answers, options: InterviewOptions = {}): readonly IncomeType[] {
  const declared = new Set(incomeTypesFromAnswers(answers))
  const gated = new Set<IncomeType>()

  if (declared.has('Gewerbe') && options.selfEmployment !== true) gated.add('Gewerbe')
  if (declared.has('Kapital') && answers['kap-depot'] === 'Krypto') gated.add('Kapital')
  if (declared.has('Vermietung') && answers['vermietung-art'] === 'Verkauf oder möbliert') gated.add('Vermietung')

  return INCOME_TYPES.filter((kind) => gated.has(kind))
}

/**
 * Life situations the single estimate does not price (wage replacement benefits it does, § 32b EStG):
 * a doppelte Haushaltsführung (§ 9 Abs. 1 Satz 3 Nr. 5 EStG), a severance pay with the Fünftelregelung
 * (§ 34 Abs. 1, Abs. 2 Nr. 2 EStG) and a Midijob or side job beside an employment, which is a second wage
 * tax certificate (§ 46 Abs. 2 Nr. 2 EStG). Beside a business without other employment the side job is
 * the only wage, which the self-employed estimate takes (`sideJobIsOnlyWage`, ADR-0101 §22).
 */
export function isUnpricedCircumstance(answers: Answers, sideJobIsOnlyWage = false): boolean {
  const sideJob = answers.nebenjob === 'Midijob' || answers.nebenjob === 'Nebenjob'
  return answers.dhf === 'Ja' || answers.abfindung === 'Ja' || (sideJob && !sideJobIsOnlyWage)
}
