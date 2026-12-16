import { asCents, type TaxOfficeReport } from '@steuereule/core'
import type { PrefillSource, RevocationResult } from './prefill-source.js'

/** The shape the public descriptions give the code (five and five characters); the official one is an open fact. */
const CODE_SHAPE = /^[A-Z0-9]{5}-[A-Z0-9]{5}$/
/** The code the fake refuses, so the refusal can be shown and tested. */
export const FAKE_REFUSED_CODE = '00000-00000'

/**
 * Synthetic reports for development and tests (ADR-0121 rule 16): for every year a wage-tax certificate and a
 * health insurance report, the same figures for every account. Never wired on a deployment.
 */
export class FakePrefillSource implements PrefillSource {
  readonly available = true
  /** Raised to hand out corrected versions, as an employer's correction would. */
  version = 1

  request(): Promise<void> {
    return Promise.resolve()
  }

  activate(_taxId: string, code: string): Promise<boolean> {
    return Promise.resolve(CODE_SHAPE.test(code) && code !== FAKE_REFUSED_CODE)
  }

  retrieve(_taxId: string, _code: string, taxYears: readonly number[]): Promise<TaxOfficeReport[]> {
    const reportedOn = (year: number) => `${year + 1}-02-20`
    return Promise.resolve(
      taxYears.flatMap((taxYear): TaxOfficeReport[] => [
        {
          id: `fake-lstb-${taxYear}`,
          kind: 'lohnsteuerbescheinigung',
          taxYear,
          sender: 'Beispiel Arbeitgeber GmbH',
          reportedOn: reportedOn(taxYear),
          version: this.version,
          amounts: { bruttoarbeitslohn: asCents(4800000), lohnsteuer: asCents(620000 + (this.version - 1) * 100), solidaritaetszuschlag: asCents(0), rvArbeitnehmer: asCents(446400), kvArbeitnehmer: asCents(391200), pvArbeitnehmer: asCents(86400), avArbeitnehmer: asCents(62400) },
        },
        { id: `fake-kv-${taxYear}`, kind: 'kranken-pflegeversicherung', taxYear, sender: 'Beispiel Krankenkasse', reportedOn: reportedOn(taxYear), version: 1, basicHealth: asCents(540000), care: asCents(110000) },
      ]),
    )
  }

  revoke(): Promise<RevocationResult> {
    return Promise.resolve('widerrufen')
  }
}
