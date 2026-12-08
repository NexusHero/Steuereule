/**
 * The evidence behind a tax rule (ADR-0125). A calculation is only as good as the weakest rule in it,
 * and the rules differ a lot: the income tax tariff is checked against the BMF's own values, a rule
 * read out of a form instruction is somebody's reading. This register says which is which, so an
 * own interpretation is visible instead of looking like settled law.
 *
 * Levels, strongest first:
 * - `gesetz`: the statute (or the form's own text) says it, and a test pins it.
 * - `bmf-beispiel`: reproduces official BMF values (programme flow chart, worked examples).
 * - `verwaltungsanweisung`: the tax administration prescribes it in writing (official ELSTER guide, BMF letter).
 * - `bescheid-paritaet`: rebuilt to the euro from a real assessment notice (one household, one tax office).
 * - `rechtsprechung`: follows a court decision, not yet confirmed by a tax office for this case.
 * - `eigene-auslegung`: our reading of an instruction; neither a notice nor an advisor confirmed it.
 * - `offen`: contested; notice and advisor treat it differently across years.
 */
export const RULE_EVIDENCE_LEVELS = ['gesetz', 'bmf-beispiel', 'verwaltungsanweisung', 'bescheid-paritaet', 'rechtsprechung', 'eigene-auslegung', 'offen'] as const
export type RuleEvidenceLevel = (typeof RULE_EVIDENCE_LEVELS)[number]

/** Levels that a tax office or the legislator has confirmed; everything else is flagged to the user. */
const CONFIRMED_LEVELS: readonly RuleEvidenceLevel[] = ['gesetz', 'bmf-beispiel', 'verwaltungsanweisung', 'bescheid-paritaet']

export interface RuleEvidence {
  readonly id: string
  readonly rule: string
  readonly level: RuleEvidenceLevel
  /** Why the level is what it is, in a sentence. */
  readonly basis: string
  /** Repo-relative files that pin the rule (tests, fixtures); each must exist. */
  readonly pinnedBy: readonly string[]
  /** Repo-relative docs (ADRs, research) that explain it; each must exist. */
  readonly documentedIn: readonly string[]
  /** What would raise the level; required for every unconfirmed rule. */
  readonly toConfirm?: string
}

export const RULE_EVIDENCE: readonly RuleEvidence[] = [
  {
    id: 'tariff-32a',
    rule: 'Income tax tariff § 32a EStG, 2022–2025, base and splitting',
    level: 'bmf-beispiel',
    basis: 'The tariff reproduces the BMF reference values of every supported year; the couple notices match on top.',
    pinnedBy: ['packages/tarif/src/__fixtures__/bmf-reference.2022.json', 'packages/tarif/src/__fixtures__/bmf-reference.2025.json', 'packages/core/src/engine/notice-parity.test.ts'],
    documentedIn: ['docs/tax/reference-cases.html'],
  },
  {
    id: 'wage-assessment-conversion',
    rule: 'Swiss wage and Swiss tax credit as the tax office converts them (CHF total times the rate, rounding)',
    level: 'bescheid-paritaet',
    basis: 'Two real notices of one couple are rebuilt to the euro; a single household and tax office.',
    pinnedBy: ['packages/core/src/engine/notice-parity.test.ts'],
    documentedIn: ['docs/adr/0094-estimate-calculates-like-the-assessment-notice.html'],
    toConfirm: 'A notice of a second household from another tax office.',
  },
  {
    id: 'nbuv-half-special-expense',
    rule: 'Half of the NBUV premium as Sonderausgabe (N-Gre Zeile 81)',
    level: 'gesetz',
    basis: 'Form instruction and § 10 EStG; both real notices treat it this way.',
    pinnedBy: ['packages/core/src/domains/n-gre.test.ts'],
    documentedIn: ['docs/adr/0072-n-gre-pension-fund-split-krankentaggeld-annual-rate.html'],
  },
  {
    id: 'nbuv-other-half-work-expenses',
    rule: 'The other half of the NBUV premium as Werbungskosten (N-Gre Zeilen 57/58, sum Zeile 59, Kz 380), because a Nichtberufsunfall includes the commute',
    level: 'verwaltungsanweisung',
    basis: 'Literal in the official guide to Anlage N-Gre (2022 to 2025, Zeilen 97 bis 98) and based on BMF 28.10.2009 Tz. 1.3; a tax office applied it in FG Baden-Württemberg 3 K 3139/19. The household\'s own tax office and advisor did not apply it in 2024 or 2025, without a stated reason.',
    pinnedBy: ['packages/core/src/domains/n-gre.test.ts'],
    documentedIn: ['docs/research/grenzgaenger-switzerland/04-nbu-werbungskosten.html', 'docs/adr/0090-real-case-findings-stream.html'],
  },
  {
    id: 'krankentaggeld-insurance-tax-free',
    rule: 'Daily sickness benefit offset by the employer through an insurance is tax free and deducted from the wage',
    level: 'rechtsprechung',
    basis: 'FG Baden-Württemberg 08.05.2019 (14 K 1955/18, 14 K 2647/18); the 2025 notice follows it, the 2024 notice does not.',
    pinnedBy: ['packages/core/src/domains/daily-benefit.test.ts'],
    documentedIn: ['docs/adr/0072-n-gre-pension-fund-split-krankentaggeld-annual-rate.html'],
    toConfirm: 'A notice or advisor statement for the year in question; the same case was treated differently in 2024 and 2025.',
  },
  {
    id: 'taggeld-source-employer-pay',
    rule: 'A daily benefit that came as continued pay of the employer (Lohnfortzahlung) stays wage, nothing is deducted',
    level: 'offen',
    basis: 'The answer decides the result by 1,833 € (2025). The user sets it; advisor and notice classified the same money differently in 2024 and 2025.',
    pinnedBy: ['packages/core/src/domains/daily-benefit.test.ts'],
    documentedIn: ['docs/adr/0072-n-gre-pension-fund-split-krankentaggeld-annual-rate.html'],
    toConfirm: 'The insurer statement or employer letter that says who paid; then the rule is a fact, not an interpretation.',
  },
]

/** @pure-helper reads the register; it applies no tax rule itself. */
export function isConfirmedLevel(level: RuleEvidenceLevel): boolean {
  return CONFIRMED_LEVELS.includes(level)
}

/** @pure-helper looks an entry up in the register. */
export function ruleEvidenceById(id: string): RuleEvidence | undefined {
  return RULE_EVIDENCE.find((r) => r.id === id)
}

/**
 * The rules a result rests on that nobody has confirmed: what the app may show as „unsere Auslegung“.
 * @pure-helper filters the register; it applies no tax rule itself.
 */
export function unconfirmedRules(ids: readonly string[]): readonly RuleEvidence[] {
  return RULE_EVIDENCE.filter((r) => ids.includes(r.id) && !isConfirmedLevel(r.level))
}
