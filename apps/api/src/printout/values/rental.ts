// Anlage V: one form per rented property, directly attributable linear depreciation, line 33.
import { shareOfRental, centsFromEuro, euroFromCents, FIRST_COMBINED_RENTAL_AFA_YEAR, buildingDepreciationEur, depreciationMonths, depreciationRatePercent } from '@steuereule/core'
import type { PrintoutFacts, RentalFacts } from './facts.js'
import { formHeader, integer, isJoint, type Fields, type Section } from './section.js'

export function rentalGap(obj: RentalFacts, year?: number): string | null {
  const unclear = [obj.mieteinnahmen, obj.werbungskosten, obj.anschaffungskosten, obj.baujahr].includes('unklar')
  if (unclear || integer(obj.mieteinnahmen) === null || integer(obj.werbungskosten) === null) return 'vermietung'
  if (!obj.strasse || !obj.plz || !obj.city) return 'vermietung'
  if (obj.anschaffungskosten === null && obj.baujahr === null && obj.depreciationAsLastYear !== false) return null
  if (obj.depreciationAsLastYear == null) return 'vermietung'
  return rentalDepreciation(obj, year) ? null : 'anlageVAfaNeu'
}

function rentalDepreciation(obj: RentalFacts, year: number | undefined): { rate: number; amount: number } | null {
  const costs = integer(obj.anschaffungskosten)
  const built = integer(obj.baujahr)
  if (costs === null || built === null || built < 1000 || (year !== undefined && built > year)) return null
  const rate = depreciationRatePercent(built)
  const months = year === undefined ? 12 : depreciationMonths(year, built, obj.acquisitionDate ?? null)
  if (rate === null || !months) return null
  const amount = buildingDepreciationEur(costs, built, months)
  if (amount === null) return null
  const acquired = obj.acquisitionDate ? Number(obj.acquisitionDate.slice(0, 4)) : null
  if (obj.depreciationAsLastYear === true) {
    return acquired === year || built === year ? null : { rate, amount }
  }
  // 2022 uses separate checkboxes, not the combined 1/2 code introduced on the 2023 form.
  if (obj.depreciationAsLastYear !== false || !year || year < FIRST_COMBINED_RENTAL_AFA_YEAR || !acquired || acquired < built) return null
  if (amount <= 0 || integer(obj.depreciationStatement ?? null) !== amount) return null
  return { rate, amount }
}

/** Zeilen 13–86: rent, Umlagen, interest, AfA and ongoing costs, the surplus and its split (Z. 86). */
function rentalAmounts(obj: RentalFacts, joint: boolean, year?: number): Fields {
  const rent = integer(obj.mieteinnahmen)
  const ongoing = integer(obj.werbungskosten)
  if (rent === null || ongoing === null) return {}
  const vValues: Fields = { 'anlV.z13Miete': String(rent), 'anlV.kz01': String(rent) }
  const umlagen = integer(obj.umlagen ?? null) ?? 0
  if (umlagen > 0) vValues['anlV.kz04'] = String(umlagen)
  vValues['anlV.z32Einnahmen'] = String(rent + umlagen)
  const schuldzinsen = integer(obj.schuldzinsen ?? null) ?? 0
  if (schuldzinsen > 0) {
    vValues['anlV.z46Text'] = 'Darlehen für das Objekt'
    vValues['anlV.z46Betrag'] = String(schuldzinsen)
    vValues['anlV.kz33'] = String(schuldzinsen)
  }
  const depreciation = rentalDepreciation(obj, year)
  if (depreciation) {
    vValues['anlV.z33Linear'] = '1'
    vValues['anlV.z33Satz'] = String(depreciation.rate).replace('.', ',')
    vValues['anlV.z33WieVorjahr'] = obj.depreciationAsLastYear ? '1' : '2'
    vValues['anlV.z33Afa'] = String(depreciation.amount)
    vValues['anlV.kz30'] = String(depreciation.amount)
  }
  // The repair invoices of the year (Kz 36, voll abzuziehende Erhaltungsaufwendungen, direkt zugeordnet).
  const repairs = obj.erhaltungsaufwand ?? 0
  if (repairs > 0) vValues['anlV.kz36'] = String(repairs)
  if (ongoing > 0) {
    vValues['anlV.z80Text'] = 'Laufende Werbungskosten'
    vValues['anlV.z80Betrag'] = String(ongoing)
    vValues['anlV.kz49'] = String(ongoing)
  }
  const sum = ongoing + repairs + schuldzinsen + (depreciation ? depreciation.amount : 0)
  const surplus = rent + umlagen - sum
  vValues['anlV.werbungskostenSumme'] = String(sum)
  vValues['anlV.ueberschuss'] = String(surplus)
  // Z. 86: in a joint return the result is attributed to both spouses (ADR-0054), half and half by default.
  if (joint) {
    const teilA = euroFromCents(shareOfRental(centsFromEuro(surplus), obj.anteilA))
    vValues['anlV.kz20'] = String(teilA)
    vValues['anlV.kz21'] = String(surplus - teilA)
  } else vValues['anlV.kz20'] = String(surplus)
  return vValues
}

/** One Anlage V: the head, the property and — once rent and costs are known — the amounts. */
export function anlageVValues(obj: RentalFacts, index: number, profile: PrintoutFacts['profile'], joint: boolean, year?: number): Fields {
  const vValues: Fields = { ...formHeader('anlV', profile, profile.steuernummer), 'anlV.lfdNr': obj.sequenceNumber ?? String(index + 1) }
  if (obj.strasse) vValues['anlV.strasse'] = obj.strasse
  if (obj.plz) vValues['anlV.plz'] = obj.plz
  if (obj.city) vValues['anlV.ort'] = obj.city
  if (obj.livingArea) {
    vValues['anlV.wohnflaeche'] = obj.livingArea
    vValues['anlV.z13Wohnflaeche'] = obj.livingArea
  }
  // Several flats of one building go into Z. 13 together, named as such.
  const units = integer(obj.einheiten ?? null)
  if (units !== null && units > 1) vValues['anlV.z13Bezeichnung'] = `${units} Wohneinheiten`
  return Object.assign(vValues, rentalAmounts(obj, joint, year))
}

export function rentalSection(facts: PrintoutFacts): Section {
  if (!facts.rental || facts.rental.length === 0) return {}
  const missing: string[] = []
  for (const obj of facts.rental) {
    const gap = rentalGap(obj, facts.taxYear)
    if (gap && !missing.includes(gap)) missing.push(gap)
  }
  return { instances: { 'anlage-v': facts.rental.map((obj, i) => anlageVValues(obj, i, facts.profile, isJoint(facts), facts.taxYear)) }, missing }
}
