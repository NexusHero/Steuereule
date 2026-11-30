// The self-employed household of `packages/core/src/engine/self-employed-household.test.ts` (2025) as the
// records a user enters: every person and figure is invented, and every expected value is derived by hand
// in that core test. This case proves the way from the records to the estimate (ADR-0054, ADR-0101).
//
// A (the account) runs a garden-supply wholesale, Roman Catholic, Regensburg. B is recorded by A: an
// architect with a small teaching wage, no church. Three children, two rented flats, a depot of B's.

export type Person = 'A' | 'B'

export interface Answer {
  readonly screen: 'interview' | 'stammdaten'
  readonly field: string
  readonly value: string
  readonly person?: Person
}

const own = (screen: Answer['screen'], fields: Record<string, string>, person?: Person): Answer[] =>
  Object.entries(fields).map(([field, value]) => ({ screen, field, value, ...(person ? { person } : {}) }))

/** The German Lohnsteuerbescheinigung of B's teaching job, as the printout of the electronic certificate reads. */
const LSTB_B = [
  'Ausdruck der elektronischen Lohnsteuerbescheinigung für 2025',
  'Arbeitgeber: Fachschule für Bautechnik (Beispiel)',
  'Steuerklasse: IV',
  '3. Bruttoarbeitslohn einschl. Sachbezüge ohne 9. und 10.    18.000,00',
  '4. Einbehaltene Lohnsteuer von 3.                           1.104,00',
  '5. Einbehaltener Solidaritätszuschlag                         0,00',
  '6. Einbehaltene Kirchensteuer des Arbeitnehmers                 0,00',
  '22a Arbeitgeberanteil zur gesetzlichen Rentenversicherung   1.674,00',
  '23a Arbeitnehmeranteil zur gesetzlichen Rentenversicherung  1.674,00',
  '24a Steuerfreie Arbeitgeberzuschüsse zur Krankenversicherung 0,00',
  '24c Steuerfreie Arbeitgeberzuschüsse zur Pflegeversicherung  0,00',
  '25. Arbeitnehmerbeiträge zur gesetzlichen Krankenversicherung 1.539,00',
  '26. Arbeitnehmerbeiträge zur sozialen Pflegeversicherung     324,00',
  '27. Arbeitnehmerbeiträge zur Arbeitslosenversicherung        234,00',
].join('\n')

const cents = (eur: number): number => Math.round(eur * 100)

export interface Booking {
  readonly date: string
  readonly documentNumber: string
  readonly text: string
  readonly lines: readonly { readonly account: string; readonly side: 'debit' | 'credit'; readonly amount: number; readonly taxKey?: string; readonly amountIs?: 'net' | 'gross' }[]
}

export const SELBSTSTAENDIGER_HAUSHALT = {
  year: 2025,
  personA: { firstName: 'Jorinde', lastName: 'Falkenrath' },
  personB: { firstName: 'Tammo', lastName: 'Falkenrath' },
  children: [
    { firstName: 'Mila', lastName: 'Falkenrath', geburtsdatum: '2012-03-14', healthBasicEur: '720', careEur: '90' },
    { firstName: 'Jannis', lastName: 'Falkenrath', geburtsdatum: '2016-09-02', healthBasicEur: '720', careEur: '90' },
    { firstName: 'Ole', lastName: 'Falkenrath', geburtsdatum: '2025-05-20', healthBasicEur: '0', careEur: '0' },
  ],
  answers: [
    ...own('stammdaten', { geburtsdatum: '08.02.1984', religion: 'RK', kirchensteuerpflichtig: 'true', familienstand: 'verheiratet', strasse: 'Beispielgasse', hausnummer: '7', plz: '93047', wohnort: 'Regensburg' }, 'A'),
    ...own('stammdaten', { geburtsdatum: '19.11.1982', kirchensteuerpflichtig: 'false', familienstand: 'verheiratet' }, 'B'),
    ...own('interview', {
      job: 'Selbstständig',
      familienstand: 'Verheiratet',
      kinder: '2 oder mehr',
      ausland: 'Nein',
      lohnersatz: 'Nein',
      // A's own provision: Basisrente 12.000 €, voluntary statutory KV without Krankengeld 9.840 €, PV 2.160 €, liability 600 €.
      altersvorsorge: 'Ja',
      'av-basisrente-betrag': '12000',
      'kv-pv': 'Ja',
      'kv-pv-art': 'Gesetzlich (freiwillig)',
      'kv-pv-betrag': '9840',
      'kv-krankengeld': 'Nein',
      'pv-betrag': '2160',
      versicherungen: 'Ja',
      'versicherungen-betrag': '600',
      spenden: 'Ja',
      'spenden-betrag': '1200',
      // Vorauszahlungen of the year: 40.000 € income tax and 1.200 € Soli.
      'vorauszahlungen-gate': 'Ja',
      'vorauszahlungen-betrag': '41200',
      einkuenfte: 'Kapitalerträge',
      'kap-depot': 'Ausländischer Broker',
    }),
    // B's way to the school, above the Arbeitnehmer-Pauschbetrag; entered as training cost of 1.512 €.
    ...own('interview', { lohnersatz: 'Nein', fortbildung: 'Ja', 'fortbildung-kosten': '1512' }, 'B'),
  ] as readonly Answer[],
  lstbB: { fileName: 'lstb-2025-b.pdf', text: LSTB_B },
  /** Flat 1 (1998): 13.200 + 2.400 − 3.150 − 4.100 − 4.800 = 3.550 €. Flat 2 (1921, new roof): 8.400 + 1.800 − 9.650 − 3.900 − 4.500 = −7.850 €. */
  rentals: [
    { mieteinnahmen: 13_200, werbungskosten: 3_150, anschaffungskosten: 240_000, baujahr: 1998, umlagen: '2400', schuldzinsen: '4100' },
    { mieteinnahmen: 8_400, werbungskosten: 9_650, anschaffungskosten: 180_000, baujahr: 1921, umlagen: '1800', schuldzinsen: '3900' },
  ],
  /** B's depot at a foreign broker: 9.600 €, nothing withheld. */
  capital: { kapitalertraege: 9_600, inhaber: 'B' as const },
  /**
   * A's wholesale in short (the full year is `test/business-full-year.test.ts`): revenue 300.000 €, costs
   * 147.850,89 €, Gewerbesteuer-Vorauszahlungen 18.000 € → Jahresüberschuss 134.149,11 €, taxable profit 152.149,11 €.
   */
  businessA: {
    profile: { name: 'Gartenbedarf Großhandel (Beispiel)', confirmedKind: 'gewerbe', mode: 'bilanz', chart: 'SKR04', smallBusiness: false, vatMethod: 'soll', multiplierOverride: 425, startDate: '2019-04-01' },
    bookings: [
      { date: '2025-06-30', documentNumber: 'AR-2025-1', text: 'Erlöse des Jahres', lines: [{ account: '1800', side: 'debit', amount: cents(357_000) }, { account: '4400', side: 'credit', amount: cents(300_000), taxKey: 'ust19', amountIs: 'net' }] },
      { date: '2025-07-31', documentNumber: 'ER-2025-1', text: 'Wareneinkauf des Jahres', lines: [{ account: '5200', side: 'debit', amount: cents(147_850.89) }, { account: '1800', side: 'credit', amount: cents(147_850.89) }] },
      { date: '2025-11-15', documentNumber: 'GS-2025-1', text: 'Gewerbesteuer-Vorauszahlungen', lines: [{ account: '7610', side: 'debit', amount: cents(18_000) }, { account: '1800', side: 'credit', amount: cents(18_000) }] },
    ] as readonly Booking[],
  },
  /** B's architecture office (EÜR, SKR03): fees 70.000 € net, costs 11.600 € net, the VAT balance of 11.096 € paid → 58.400 €. */
  businessB: {
    profile: { name: 'Architekturbüro (Beispiel)', confirmedKind: 'freiberuf', mode: 'euer', chart: 'SKR03', smallBusiness: false, vatMethod: 'ist', startDate: '2015-01-01' },
    bookings: [
      { date: '2025-05-15', documentNumber: 'HR-2025-1', text: 'Honorare', lines: [{ account: '1200', side: 'debit', amount: cents(83_300) }, { account: '8400', side: 'credit', amount: cents(83_300), taxKey: 'ust19' }] },
      { date: '2025-08-20', documentNumber: 'ER-2025-1', text: 'Bürokosten', lines: [{ account: '4930', side: 'debit', amount: cents(13_804), taxKey: 'vst19' }, { account: '1200', side: 'credit', amount: cents(13_804) }] },
      { date: '2025-12-10', documentNumber: 'UST-2025-1', text: 'Umsatzsteuer-Vorauszahlungen', lines: [{ account: '1780', side: 'debit', amount: cents(11_096) }, { account: '1200', side: 'credit', amount: cents(11_096) }] },
    ] as readonly Booking[],
  },
  /** Derived by hand in the core test. */
  expected: {
    taxableIncomeEur: 166_841.11,
    tradeProfitEur: 152_149.11,
    freelanceProfitEur: 58_400,
    provisionEur: 29_096,
    tradeTaxCreditEur: 17_864,
    incomeTaxEur: 40_444,
    soliEur: 104.5,
    churchTaxEur: 2_754,
    // 1.104 € wage tax + 41.200 € prepaid − 40.444 − 104,50 − 2.754.
    resultEur: -998.5,
  },
} as const
