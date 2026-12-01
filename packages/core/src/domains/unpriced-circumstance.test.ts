import { describe, expect, it } from 'vitest'
import { isUnpricedCircumstance } from './income-types'

describe('isUnpricedCircumstance', () => {
  it.each([
    [{ dhf: 'Ja' }, true],
    [{ abfindung: 'Ja' }, true],
    [{ nebenjob: 'Nebenjob' }, true],
    [{ nebenjob: 'Midijob' }, true],
    [{ dhf: 'Nein', abfindung: 'Nein', nebenjob: 'Nein' }, false],
    [{ lohnersatz: 'Ja' }, false],
    [{}, false],
  ])('%o → %s', (answers, expected) => {
    expect(isUnpricedCircumstance(answers)).toBe(expected)
  })

  it('a side job beside a business alone is the only wage and is priced', () => {
    expect(isUnpricedCircumstance({ nebenjob: 'Midijob' }, true)).toBe(false)
    expect(isUnpricedCircumstance({ nebenjob: 'Nebenjob', dhf: 'Ja' }, true)).toBe(true)
  })
})
