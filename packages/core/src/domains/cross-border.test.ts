import { asRappen } from '../common/cents'
import { describe, expect, it } from 'vitest'
import { officialMonthlyRate } from './exchange-rate'
import {
  deserializeSalaryCertificateField,
  crossBorderStatus,
  crossBorderInRappen,
  swissTreatyStatus,
  SALARY_CERTIFICATE_FIELDS,
  openSalaryCertificateFields,
  serializeSalaryCertificateField,
  offsetAllowances,
  type SalaryCertificateValues,
} from './cross-border'

// ADR-029/036/013 — the Grenzgänger-CH domain: the 60-Tage rule (Art. 15a Abs. 2 DBA-CH), the guided Lohnausweis
// mask, and the CH line items (CHF→EUR, provenance-carrying, no invented formula).

const RATE = officialMonthlyRate('2026-01', 0.9412)

describe('grenzgaengerStatus — 60-Tage-Regel (Art. 15a Abs. 2 DBA-CH)', () => {
  it('DE-Wohnsitz with ≤ 60 Nichtrückkehrtage is an echter Grenzgänger — 46 to 60 included', () => {
    expect(crossBorderStatus('Deutschland', 0)).toBe('echter-grenzgaenger')
    expect(crossBorderStatus('Deutschland', 46)).toBe('echter-grenzgaenger')
    expect(crossBorderStatus('Deutschland', 60)).toBe('echter-grenzgaenger')
  })

  it('more than 60 Nichtrückkehrtage ends Grenzgänger status', () => {
    expect(crossBorderStatus('Deutschland', 61)).toBe('kein-grenzgaenger')
  })

  it('a CH-Wohnsitz is never a Grenzgänger', () => {
    expect(crossBorderStatus('Schweiz', 0)).toBe('kein-grenzgaenger')
  })

  it('rejects a negative or non-integer day count', () => {
    expect(() => crossBorderStatus('Deutschland', -1)).toThrow(RangeError)
    expect(() => crossBorderStatus('Deutschland', 1.5)).toThrow(RangeError)
  })
})

describe('LOHNAUSWEIS_FELDER — ADR-036 the guided mask (Ziffern 1–15)', () => {
  it('lists 15 Ziffern in paper order', () => {
    expect(SALARY_CERTIFICATE_FIELDS).toHaveLength(15)
    expect(SALARY_CERTIFICATE_FIELDS[0]).toMatchObject({ digit: '1', id: 'lohn' })
    expect(SALARY_CERTIFICATE_FIELDS[14]).toMatchObject({ digit: '15', id: 'bemerkungen', kind: 'freitext' })
  })

  it('marks exactly the ADR-029-relevant fields as postenRelevant', () => {
    const relevant = SALARY_CERTIFICATE_FIELDS.filter((f) => f.itemsRelevant).map((f) => f.id)
    expect(relevant).toEqual(['bruttolohn-total', 'berufliche-vorsorge', 'quellensteuer'])
  })
})

describe('offeneLohnausweisFelder — the honest "offen" list', () => {
  it('an echter Grenzgänger needs Bruttolohn, PK and Quellensteuer', () => {
    expect(openSalaryCertificateFields({}, 'echter-grenzgaenger')).toEqual([
      'bruttolohn-total',
      'berufliche-vorsorge',
      'quellensteuer',
    ])
  })

  it('a CH-Ansässiger needs Bruttolohn and PK but NOT Quellensteuer', () => {
    expect(openSalaryCertificateFields({}, 'kein-grenzgaenger')).toEqual(['bruttolohn-total', 'berufliche-vorsorge'])
  })

  it('present fields drop out of the open list', () => {
    const values: SalaryCertificateValues = { 'bruttolohn-total': 84000, 'berufliche-vorsorge': 5000, quellensteuer: 3780 }
    expect(openSalaryCertificateFields(values, 'echter-grenzgaenger')).toEqual([])
  })
})

describe('zulagenVerrechnen — ADR-029 point 6 netting against Kindergeld', () => {
  it('a Zulage above Kindergeld nets to a positive surplus', () => {
    expect(offsetAllowances(3000, 2500)).toBe(500)
  })

  it('a Zulage below Kindergeld nets negative', () => {
    expect(offsetAllowances(2000, 2500)).toBe(-500)
  })

  it('equal amounts net to zero', () => {
    expect(offsetAllowances(2500, 2500)).toBe(0)
  })

  it('rejects negative inputs', () => {
    expect(() => offsetAllowances(-1, 100)).toThrow(RangeError)
  })
})

describe('Swiss statement line items in rappen and cents (ADR-0029, ADR-0036)', () => {
  const values = {
    'bruttolohn-total': asRappen(8_400_000), 'berufliche-vorsorge': asRappen(500_000), quellensteuer: asRappen(378_000),
  }
  const input = { salaryCertificate: values, status: 'echter-grenzgaenger', exchangeRate: RATE, gated: [] } as const

  it('keeps printed amounts, rate, digit, provenance and role and sums the exact cent amounts of the displayed items', () => {
    const { items, summary } = crossBorderInRappen({ ...input, saeule3aChf: asRappen(700_000), krankenkasseChf: asRappen(300_000) })
    expect(items).toEqual([
      { id: 'ch-lohnausweis-bruttolohn-total', kind: 'Bruttolohn', digit: '8', amountChf: 8_400_000, exchangeRate: RATE, amountEur: 7_906_080, role: 'einnahme' },
      { id: 'ch-lohnausweis-berufliche-vorsorge', kind: 'Pensionskasse', digit: '10', amountChf: 500_000, exchangeRate: RATE, amountEur: 470_600, role: 'vorsorgeaufwand' },
      { id: 'ch-lohnausweis-quellensteuer', kind: 'Quellensteuer', digit: '12', amountChf: 378_000, exchangeRate: RATE, amountEur: 355_774, role: 'anrechnung' },
      { id: 'ch-saeule-3a', kind: 'Saeule3a', amountChf: 700_000, exchangeRate: RATE, amountEur: 658_840, role: 'vorsorgeaufwand' },
      { id: 'ch-krankenkasse', kind: 'Krankenkasse', amountChf: 300_000, exchangeRate: RATE, amountEur: 282_360, role: 'vorsorgeaufwand' },
    ])
    expect(summary).toEqual({ kind: 'bestimmt', einnahmen: 7_906_080, vorsorgeaufwand: 470_600 + 658_840 + 282_360, anrechnung: 355_774 })
  })

  it('preserves one extra rappen through the statement summary', () => {
    const { items, summary } = crossBorderInRappen({ ...input, salaryCertificate: { ...values, quellensteuer: asRappen(378_001) } })
    expect(items[2]).toMatchObject({ amountChf: 378_001, amountEur: 355_775 })
    expect(summary.anrechnung).toBe(355_775)
  })

  it('keeps a premium below one euro in the statement summary', () => {
    const { summary } = crossBorderInRappen({ ...input, krankenkasseChf: asRappen(1) })
    expect(summary.vorsorgeaufwand).toBe(470_601)
  })

  it('does not insert missing PK or withholding as zero and ignores non-folded AHV', () => {
    const { items, summary } = crossBorderInRappen({ ...input, salaryCertificate: { 'bruttolohn-total': asRappen(8_400_000), 'ahv-beitraege': asRappen(400_000) } })
    expect(items.map(i => i.kind)).toEqual(['Bruttolohn'])
    expect(summary).toMatchObject({ kind: 'offen', openItems: 2, vorsorgeaufwand: 0, anrechnung: 0 })
  })

  it('omits absent optional contributions and carries gated income types', () => {
    expect(crossBorderInRappen(input).summary).toMatchObject({ kind: 'bestimmt', vorsorgeaufwand: 470_600 })
    expect(crossBorderInRappen({ ...input, gated: ['Kapital'] }).summary).toMatchObject({ kind: 'offen', gated: ['Kapital'] })
  })
})

describe('Lohnausweis-mask persistence encoding — one truth (ADR-0033)', () => {
  it('round-trips offen / unklar / erfasst', () => {
    expect(serializeSalaryCertificateField(null)).toBeNull()
    expect(serializeSalaryCertificateField('unklar')).toBe('unklar')
    expect(serializeSalaryCertificateField(84000)).toBe('84000')
    expect(deserializeSalaryCertificateField(null)).toBeNull()
    expect(deserializeSalaryCertificateField('unklar')).toBe('unklar')
    expect(deserializeSalaryCertificateField('84000')).toBe(84000)
  })

  it('rejects an invalid amount and a corrupt stored value', () => {
    expect(() => serializeSalaryCertificateField(-1)).toThrow(RangeError)
    expect(serializeSalaryCertificateField(1.5)).toBe('1.5')
    expect(deserializeSalaryCertificateField('1234.01')).toBe(1234.01)
    expect(() => serializeSalaryCertificateField(1.005)).toThrow(RangeError)
    expect(() => deserializeSalaryCertificateField('kaputt')).toThrow(Error)
  })
})

it('separates the 2026 regular-return threshold from the individual non-return limit', () => {
  const facts = { year: 2026, agreedDays: 200, roundTrips: 40, nonReturnLimit: 36 }
  expect(swissTreatyStatus('Deutschland', 36, facts)).toBe('echter-grenzgaenger')
  expect(swissTreatyStatus('Deutschland', 37, facts)).toBe('kein-grenzgaenger')
  expect(swissTreatyStatus('Deutschland', 36, { ...facts, roundTrips: 39 })).toBe('kein-grenzgaenger')
  expect(swissTreatyStatus('Deutschland', 36, { year: 2026 })).toBeNull()
  expect(swissTreatyStatus('Deutschland', 36, { ...facts, roundTrips: 201 })).toBeNull()
  expect(swissTreatyStatus('Deutschland', 0, { ...facts, nonReturnLimit: -1 })).toBeNull()
  expect(swissTreatyStatus('Deutschland', 61, { year: 2026 })).toBe('kein-grenzgaenger')
  expect(swissTreatyStatus('Deutschland', 60, { year: 2025 })).toBe('echter-grenzgaenger')
})

describe('the documented individual limit takes precedence in a partial year', () => {
  it.each([[60, 59, true], [60, 60, true], [60, 61, false], [30, 29, true], [30, 30, true], [30, 35, false]] as const)(
    'limit %i with %i professional non-return days', (nonReturnLimit, days, qualifies) => {
      const status = swissTreatyStatus('Deutschland', days, { year: 2025, nonReturnLimit })
      expect(status).toBe(qualifies ? 'echter-grenzgaenger' : 'kein-grenzgaenger')
    },
  )
})
