import type { ChCertificateRead, Rappen } from '@steuereule/core'

/** Remarks identify a premium paid by the employer. Both the inferred full share and the amount need review. */
export function employerPremiumReview(premiums: ChCertificateRead['employerPremiums']) {
  const fields: { field: string; label: string; value: { rappen: Rappen } | string }[] = []
  const add = (name: 'krankentaggeld' | 'nbuv', amount: Rappen | null, label: string) => {
    if (amount === null) return
    fields.push(
      { field: name + 'ArbeitgeberProzent', label: label + ': Anteil des Arbeitgebers (%)', value: String(premiums[`${name}ArbeitgeberProzent`] ?? 100) },
      { field: name + 'ArbeitgeberChf', label: label + ': Beitrag des Arbeitgebers (CHF)', value: { rappen: amount } },
    )
  }
  add('krankentaggeld', premiums.krankentaggeldArbeitgeberRappen, 'Krankentaggeldversicherung')
  add('nbuv', premiums.nbuvArbeitgeberRappen, 'Nichtberufsunfallversicherung')
  return fields
}
