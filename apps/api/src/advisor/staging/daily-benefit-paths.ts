import {
  ADVISOR_LEGAL_SOURCES,
  DAILY_BENEFIT_CONTRADICTION,
  DAILY_BENEFIT_RECOMMENDATION_REASON,
  formatChf,
  type AdvisorActionProposal,
  type AdvisorMessageMeta,
  type ChDailyBenefitRemark,
  type DailyBenefitHintContext,
  type DailyBenefitSource,
} from '@steuereule/core'
import { newActionId } from '../../common/action-id.js'
import type { DocumentDraftsInput } from '../../receipt/document-staging.port.js'

/** Ziffer 8 and 9 of the statement just read, for the AHV hint and the recommendation. */
export function dailyBenefitContext(taxYear: number, input: DocumentDraftsInput): DailyBenefitHintContext {
  const amountOf = (field: string): number | null => {
    const value = input.fields.find((item) => (item.screen ?? input.screen) === 'chLohnausweis' && item.field === field)?.value
    return typeof value === 'number' ? value : null
  }
  return { taxYear, grossWageChf: amountOf('bruttolohn-total'), ahvContributionsChf: amountOf('ahv-beitraege') }
}

/**
 * The two treatments of a daily benefit a wage statement names (ADR-0093): not deducted, or deducted
 * with the benefit statement as proof. Alternatives of one group; the user picks one. A sickness benefit
 * goes to its field, a benefit of the accident insurance (UVG/SUVA) to the other: both leave the wage,
 * only the accident benefit raises the tax rate (§ 32b EStG).
 *
 * With `recommended` the remark and Ziffer 9 agree that an insurance paid the benefit: the deduction is
 * marked as the recommendation and not deducting carries the contradiction, the user still chooses.
 */
export function dailyBenefitPaths(kind: ChDailyBenefitRemark['kind'], amountChf: number, input: DocumentDraftsInput, recommended = false): NonNullable<AdvisorMessageMeta['twoPaths']> {
  const paths = plainDailyBenefitPaths(kind, amountChf, input)
  if (!recommended) return paths
  return {
    ...paths,
    safePath: { ...paths.safePath, reason: `${paths.safePath.reason} ${DAILY_BENEFIT_CONTRADICTION}` },
    maxPath: { ...paths.maxPath, label: `${paths.maxPath.label} (empfohlen)`, reason: `${paths.maxPath.reason} ${DAILY_BENEFIT_RECOMMENDATION_REASON}` },
  }
}

function plainDailyBenefitPaths(kind: ChDailyBenefitRemark['kind'], amountChf: number, input: DocumentDraftsInput): NonNullable<AdvisorMessageMeta['twoPaths']> {
  const accident = kind === 'accident'
  const group = newActionId()
  // Taking the deduction answers where the money came from too (ADR-0072, Punkt 5). Not deducting leaves the
  // source open (continued pay, or a benefit outside Ziffer 8): the 0 answers the question either way.
  const deducted: DailyBenefitSource = accident ? 'unfallversicherung' : 'krankentaggeldversicherung'
  const path = (suffix: 'safe' | 'max', value: number, label: string, reason: string): AdvisorActionProposal => ({
    actionId: `${group}-${suffix}`,
    alternativeGroup: group,
    status: 'pending',
    screen: 'chLohnausweis',
    field: accident ? 'steuerfreiesUnfalltaggeldChf' : 'steuerfreiesKrankentaggeldChf',
    instance: null,
    ...(input.person === 'B' ? { person: 'B' as const } : {}),
    label,
    previousValue: null,
    expectedPreviousValue: null,
    newValue: String(value),
    beforeRefundEur: 0,
    afterRefundEur: 0,
    deltaEur: 0,
    effect: 'not-computable',
    effectHint: 'Die Wirkung zeigt die Schätzung, sobald der Lohnausweis übernommen ist.',
    reason,
    sourceId: input.sourceId,
    paragraph: ADVISOR_LEGAL_SOURCES[input.sourceId].paragraph,
    ...(input.receiptId ? { receiptId: input.receiptId } : {}),
    ...(suffix === 'max' ? { companionFields: { taggeldQuelle: deducted }, companionExpectedValues: { taggeldQuelle: null } } : {}),
  })
  if (accident) {
    return {
      title: 'Ausgezahltes Unfalltaggeld (UVG/SUVA): im Bruttolohn (Ziffer 8) enthalten?',
      sourceId: input.sourceId,
      safePath: path('safe', 0, 'Unfalltaggeld nicht abziehen', 'Das Unfalltaggeld ist nicht im Bruttolohn Ziffer 8 enthalten (oder du bist nicht sicher): Der Lohn bleibt, wie er auf dem Ausweis steht.'),
      maxPath: {
        ...path(
          'max',
          amountChf,
          `Unfalltaggeld ${formatChf(amountChf)} abziehen`,
          'Das Unfalltaggeld ist im Bruttolohn Ziffer 8 enthalten: Es ist steuerfrei und wird vom Lohn abgezogen (Anlage N-Gre, Zeile „SUVA – Geld“), erhöht aber den Steuersatz (Progressionsvorbehalt, § 32b EStG).',
        ),
        evidenceHint: 'Bitte die ergänzende Bescheinigung des Arbeitgebers oder die Taggeld-Abrechnung der Unfallversicherung aufbewahren.',
      },
    }
  }
  return {
    title: 'Ausgezahltes Krankentaggeld: im Bruttolohn (Ziffer 8) enthalten?',
    sourceId: input.sourceId,
    safePath: path('safe', 0, 'Krankentaggeld nicht abziehen', 'Lohnfortzahlung des Arbeitgebers ohne Versicherung, oder das Taggeld ist nicht im Bruttolohn Ziffer 8 enthalten (oder du bist nicht sicher): Der Lohn bleibt, wie er auf dem Ausweis steht.'),
    maxPath: {
      ...path('max', amountChf, `Krankentaggeld ${formatChf(amountChf)} abziehen`, 'Das Taggeld kam von der Krankentaggeldversicherung und ist im Bruttolohn Ziffer 8 enthalten: Es ist steuerfrei und wird vom Lohn abgezogen (Anlage N-Gre Zeile 9). Stockt der Arbeitgeber auf, wird nur der Teil der Versicherung abgezogen.'),
      evidenceHint: 'Bitte die Taggeld-Abrechnung des Versicherers aufbewahren.',
    },
  }
}
