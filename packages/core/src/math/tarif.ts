/**
 * The tariff lives in its own package, `@steuereule/tarif`, which can be published on its own. This
 * file is the seam between it and the core: it re-exports the package and keeps the German names the
 * rest of the core uses, so the package can use plain English names without touching every caller.
 */
export * from '@steuereule/tarif'
export {
  churchTaxAmount as kirchensteuer,
  solidaritySurcharge as solidaritaetszuschlag,
  solidaritySurchargeInCents as solidaritaetszuschlagInCents,
} from '@steuereule/tarif'
