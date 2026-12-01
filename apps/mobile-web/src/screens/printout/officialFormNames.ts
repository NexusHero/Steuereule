// German by design: the names of the official BMF Vordrucke ("Hauptvordruck ESt 1 A", "Anlage N", …) as
// the printed forms carry them. The tax office only knows these German forms, so the live viewer and the
// structured preview (Glas-Erklärung) name them
// the same way in every app language (i18n/germanCopy.test.tsx lists this module as deliberately German).

/** The Vordrucke the live viewer shows, in the order of its chips: `title` heads the viewer, `short` is the chip. */
export const OFFICIAL_VORDRUCKE: ReadonlyArray<{ readonly id: string; readonly title: string; readonly short: string }> = [
  { id: 'est-1-a', title: 'Hauptvordruck ESt 1 A', short: 'ESt 1 A' },
  { id: 'anlage-n', title: 'Anlage N (Arbeitnehmer & Werbungskosten)', short: 'Anlage N' },
  { id: 'anlage-n-gre', title: 'Anlage N-Gre (Grenzgänger Schweiz)', short: 'Anlage N-Gre' },
  { id: 'anlage-vorsorgeaufwand', title: 'Anlage Vorsorgeaufwand', short: 'Vorsorge' },
  { id: 'anlage-kind', title: 'Anlage Kind', short: 'Anlage Kind' },
  { id: 'anlage-v', title: 'Anlage V (Vermietung)', short: 'Anlage V' },
  { id: 'anlage-kap', title: 'Anlage KAP (Kapitalerträge)', short: 'Anlage KAP' },
  { id: 'anlage-r', title: 'Anlage R (Renten)', short: 'Anlage R' },
  { id: 'anlage-sonderausgaben', title: 'Anlage Sonderausgaben', short: 'Sonderausg.' },
  { id: 'anlage-haushaltsnahe-aufwendungen', title: 'Anlage Haushaltsnahe Aufwendungen', short: 'Haushalt' },
  { id: 'anlage-aussergewoehnliche-belastungen', title: 'Anlage Außergewöhnliche Belastungen', short: 'Außerg. Bel.' },
  { id: 'anlage-av', title: 'Anlage AV (Riester)', short: 'Anlage AV' },
]

/** The section titles of the structured preview (Glas-Erklärung): the Vordruck a section's rows stand on. */
export const GLASS_SECTION_TITLES = {
  est1a: 'Hauptvordruck ESt 1 A',
  vorsorgeSonderausgaben: 'Anlage Vorsorgeaufwand, Sonderausgaben & AV',
  haushaltAgb: 'Anlage Haushaltsnahe Aufwendungen & Außerg. Belastungen',
  anlageKap: 'Anlage KAP',
  anlageR: 'Anlage R',
  anlageN: 'Anlage N',
  anlageNGre: 'Anlage N-Gre',
  anlageKind: 'Anlage Kind',
  anlageV: 'Anlage V',
} as const
