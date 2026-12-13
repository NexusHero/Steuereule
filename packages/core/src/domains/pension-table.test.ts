// The Ertragsanteil table of § 22 Nr. 1 Satz 3 Buchst. a Doppelbuchst. bb Satz 4 EStG, for every age.
//
// pension.test.ts pins ten ages. The mutation report of 2026-12-02 showed that most rows of the table could
// be changed without a test noticing. Here the table is written a second time, in another shape: the age at
// which each percentage begins. Both transcriptions come from the statute's table; an error in one of them
// shows as a difference, an error made in both does not.
import { describe, expect, it } from 'vitest'
import { EMPTY_PENSION, PENSION_FIELDS, incomePortionPercent, setPensionField, setPensionType, type PensionType } from './pension'

/** [first completed age, Ertragsanteil in percent], from 59 % at birth down to 1 % from 97 on. */
const STARTS: readonly (readonly [number, number])[] = [
  [0, 59], [2, 58], [4, 57], [6, 56], [9, 55], [11, 54], [13, 53], [15, 52], [17, 51], [19, 50],
  [21, 49], [23, 48], [25, 47], [27, 46], [28, 45], [30, 44], [32, 43], [33, 42], [35, 41], [36, 40],
  [38, 39], [39, 38], [41, 37], [42, 36], [43, 35], [45, 34], [46, 33], [48, 32], [49, 31], [50, 30],
  [51, 29], [53, 28], [54, 27], [55, 26], [57, 25], [58, 24], [59, 23], [60, 22], [62, 21], [63, 20],
  [64, 19], [65, 18], [67, 17], [68, 16], [69, 15], [71, 14], [72, 13], [74, 12], [75, 11], [76, 10],
  [78, 9], [80, 8], [81, 7], [83, 6], [85, 5], [88, 4], [92, 3], [94, 2], [97, 1],
]

function byStarts(age: number): number {
  let percent = 0
  for (const [from, value] of STARTS) if (age >= from) percent = value
  return percent
}

describe('Ertragsanteil table — every age', () => {
  it('the second transcription has one row per percentage from 59 down to 1', () => {
    expect(STARTS.map(([, percent]) => percent)).toEqual(Array.from({ length: 59 }, (_, i) => 59 - i))
    expect(STARTS.map(([from]) => from)).toEqual(STARTS.map(([from]) => from).sort((a, b) => a - b))
  })

  it.each(Array.from({ length: 121 }, (_, age) => [age, byStarts(age)] as const))('completed age %i → %i %%', (age, percent) => {
    expect(incomePortionPercent(age)).toBe(percent)
  })

  it('never rises with the age and falls by one percentage point at a time', () => {
    for (let age = 1; age <= 120; age++) {
      const step = incomePortionPercent(age - 1)! - incomePortionPercent(age)!
      expect([0, 1]).toContain(step)
    }
  })
})

describe('pension mask — the fields and what the setters refuse', () => {
  it('has exactly these fields, all open at the start', () => {
    expect(PENSION_FIELDS).toEqual(['jahresbetrag', 'rentenbeginnJahr', 'alterBeiRentenbeginn', 'rentenfreibetrag'])
    expect(EMPTY_PENSION).toEqual({ kind: null, jahresbetrag: { kind: 'offen' }, rentenbeginnJahr: { kind: 'offen' }, alterBeiRentenbeginn: { kind: 'offen' }, rentenfreibetrag: { kind: 'offen' } })
  })

  it('names the field and the rule when an amount is refused', () => {
    expect(() => setPensionField(EMPTY_PENSION, 'jahresbetrag', { kind: 'erfasst', value: -1 })).toThrow('rente: "jahresbetrag" erfasst value must be a non-negative integer')
    expect(() => setPensionField(EMPTY_PENSION, 'rentenbeginnJahr', { kind: 'erfasst', value: 0.5 })).toThrow(RangeError)
    expect(() => setPensionField(EMPTY_PENSION, 'jahresbetrag', { kind: 'erfasst', value: Number.POSITIVE_INFINITY })).toThrow(RangeError)
  })

  it('accepts zero and leaves the mask untouched by an open or unclear state', () => {
    expect(setPensionField(EMPTY_PENSION, 'jahresbetrag', { kind: 'erfasst', value: 0 }).jahresbetrag).toEqual({ kind: 'erfasst', value: 0 })
    expect(setPensionField(EMPTY_PENSION, 'jahresbetrag', { kind: 'unklar' }).jahresbetrag).toEqual({ kind: 'unklar' })
  })

  it('names the type when it is not a declared one, and accepts null', () => {
    expect(() => setPensionType(EMPTY_PENSION, 'Leibrente' as PensionType)).toThrow('rente: "Leibrente" is not a declared Rentenart')
    expect(setPensionType({ ...EMPTY_PENSION, kind: 'GesetzlicheRente' }, null).kind).toBeNull()
  })
})
