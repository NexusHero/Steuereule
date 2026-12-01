import { POSTAL_CODE_TABLE } from './postal-codes.data'
import { GERMAN_STATES } from './public-holidays'

/**
 * PLZ → Ort and Bundesland from the bundled OpenStreetMap table (#451 slice 3). Pure and offline:
 * the postal code never leaves the device (decision 7).
 */
export type GermanState = (typeof GERMAN_STATES)[number]

export interface PostalCodePlace {
  readonly city: string
  readonly state: GermanState
}

export type PostalCodeLookup =
  | { readonly kind: 'found'; readonly places: readonly PostalCodePlace[] }
  | { readonly kind: 'invalid' }
  | { readonly kind: 'unknown' }

let index: ReadonlyMap<string, readonly PostalCodePlace[]> | null = null

function isGermanState(value: string): value is GermanState {
  return (GERMAN_STATES as readonly string[]).includes(value)
}

function buildIndex(): ReadonlyMap<string, readonly PostalCodePlace[]> {
  const map = new Map<string, readonly PostalCodePlace[]>()
  for (const line of POSTAL_CODE_TABLE.split('\n')) {
    const [plz, rest] = line.split('=')
    if (!plz || !rest) continue
    const places = rest.split('|').flatMap((entry) => {
      const [city, state] = entry.split('~')
      return city && state && isGermanState(state) ? [{ city, state }] : []
    })
    map.set(plz, places)
  }
  return map
}

export function lookupPostalCode(raw: string): PostalCodeLookup {
  const plz = raw.trim()
  if (!/^\d{5}$/.test(plz)) return { kind: 'invalid' }
  index ??= buildIndex()
  const places = index.get(plz)
  return places && places.length > 0 ? { kind: 'found', places } : { kind: 'unknown' }
}

/**
 * The Bundesland of the first German postal code in a free-text address. Null when there is none,
 * the table does not know it, or it lies in two states.
 */
export function germanStateOfAddress(address: string | null | undefined): GermanState | null {
  const postalCode = /(?<!\d)\d{5}(?!\d)/.exec(address ?? '')?.[0]
  return postalCode === undefined ? null : germanStateOfPostalCode(postalCode)
}

/**
 * The Bundesland of a postal code, which decides the church tax rate of the residence (§ 51a EStG with
 * the Kirchensteuergesetze of the Länder). Null when the code is no code, the table does not know it, or
 * it lies in two states: the rate then stays a range rather than a guess.
 */
export function germanStateOfPostalCode(postalCode: string | null | undefined): GermanState | null {
  if (!postalCode) return null
  const lookup = lookupPostalCode(postalCode)
  if (lookup.kind !== 'found') return null
  const states = new Set(lookup.places.map((place) => place.state))
  return states.size === 1 ? lookup.places[0]!.state : null
}

/** Kirchensteuersatz by Bundesland of residence (§ 51a EStG with the state church tax laws). */
export function churchTaxRateForState(state: GermanState): 0.08 | 0.09 {
  return state === 'BY' || state === 'BW' ? 0.08 : 0.09
}
