/** An invented certificate in the layout of the official form. */
export function certificate(holder: string, quellensteuer = '4.321'): string {
  return [
    'A     X          Lohnausweis - Certificat de salaire - Certificato di salario',
    '      756.1234.5678.97                                 01.02.1990',
    `D     2025                          E      01.01.2025                 31.12.2025                              G        X       Repas à la cantine`,
    'H',
    '          - PERSÖNLICH -',
    `          ${holder}`,
    '          Beispielweg 3',
    ' 1. Lohn soweit nicht unter Ziffer 2-7 aufzuführen                                       100.000',
    ' 8 Bruttolohn total / Rente - Salaire brut total / Rente                       =                  100.000',
    ' 9. Beiträge AHV/IV/EO/ALV/NBUV - Cotisations AVS/AI/APG/AC/AANP              -                      6.900',
    '10 Berufliche Vorsorge        2. Säule 10.1 Ordentliche Beiträge               -                      6.000',
    '11. Nettolohn / Rente - Salaire net / Rente                                    =                   87.100',
    `12. Quellensteuerabzug - Retenue de l'impôt à la source                                          ${quellensteuer}`,
    '15. Bemerkungen',
  ].join('\n')
}
