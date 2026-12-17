/** The filed version remains immutable. These links open the inputs of the same year. */
export type OpenAssessmentSource = (year: number, form: string, commutePerson?: 'A' | 'B') => void

export function assessmentSources(position: string, person: 'A' | 'B' | null) {
  const wage = ['anlage-n', 'anlage-n-gre']
  if (/^(fahrtweg|homeoffice|arbeitsmittel|sonstigeWerbungskosten)[AB]$/.test(position)) {
    return [{ form: 'anlage-n', commutePerson: person ?? (position.endsWith('B') ? 'B' as const : 'A' as const) }]
  }
  const sources: Record<string, string[]> = {
    bruttoarbeitslohnA: wage,
    bruttoarbeitslohnB: wage,
    anrechnung: [...wage, 'anlage-kap'],
    vorsorgeaufwand: ['anlage-vorsorgeaufwand'],
    sonderausgaben: ['anlage-sonderausgaben'],
    aussergewoehnlicheBelastungen: ['anlage-aussergewoehnliche-belastungen'],
    steuerermaessigung35a: ['anlage-haushaltsnahe-aufwendungen'],
  }
  return (sources[position] ?? []).map(form => ({ form, commutePerson: undefined }))
}
