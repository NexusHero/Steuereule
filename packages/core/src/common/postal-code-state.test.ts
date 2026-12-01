import { describe, expect, it } from 'vitest'
import { germanStateOfPostalCode } from './postal-codes'

// Entries of the bundled OpenStreetMap table (postal-codes.data.ts).
describe('germanStateOfPostalCode', () => {
  it.each([
    ['10115', 'BE'],
    ['80331', 'BY'],
    [' 80331 ', 'BY'],
  ])('%s lies in %s', (plz, state) => {
    expect(germanStateOfPostalCode(plz)).toBe(state)
  })

  it.each([
    ['97896'], // Freudenberg BW and Collenberg BY
    ['32361'], // Preußisch Oldendorf NW, Bad Essen and Melle NI
  ])('%s lies in two states: no state', (plz) => {
    expect(germanStateOfPostalCode(plz)).toBeNull()
  })

  it.each([[null], [undefined], [''], ['1011'], ['D-10115'], ['00000']])('no state for %o', (plz) => {
    expect(germanStateOfPostalCode(plz)).toBeNull()
  })
})
