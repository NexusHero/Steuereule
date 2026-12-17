import { exactCentsFromText, floorToUnit, WHOLE_EURO, type Cents } from '@steuereule/core'
import { wageColumnsMatch, type WageColumn, type WageColumns } from '../../common/wage-columns.js'
// Anlage N: the German wage, the commute and the further Werbungskosten of each employed person.
import type { FieldValues } from '../form-renderer.js'
import type { ChSalaryCertificateFacts, CommuteFacts, LifeSituationFacts, PrintoutFacts } from './facts.js'
import { addLifeSituationWorkExpenses } from './life-situations.js'
import { formHeader, germanWages, jointPersonB, type Fields, type Section } from './section.js'
import { commuteValues, waysInAnlageN } from './work-expenses.js'

interface Employee {
  readonly role: 'A' | 'B'
  readonly gross: string
  readonly wageColumns?: string | null | undefined
  readonly withheld?: string | null | undefined
  readonly solidaritaetszuschlag?: string | null | undefined
  readonly kirchensteuer?: string | null | undefined
  readonly kirchensteuerEhegatte?: string | null | undefined
  readonly lastName: string | null | undefined
  readonly firstName: string | null | undefined
  readonly commute: CommuteFacts | null | undefined
  readonly chSalaryCertificate: ChSalaryCertificateFacts | null | undefined
  readonly lifeSituations: LifeSituationFacts | null | undefined
}

// Anlage N, Zeile 5 (Kz 110/111): both gross boxes have a printed „,–“.
// Round positive wage income down per column in the taxpayer's favour only here.
// https://www.finanzamt-rente-im-ausland.de/export/sites/fmria/de/.galleries/formulare/Formulare-2025-Einkommensteuer/ESt-1_A_2025-RiA-komplett.pdf#page=7
function grossWageOnForm(amount: Cents): string {
  return String(floorToUnit(amount, WHOLE_EURO) / WHOLE_EURO)
}

function taxCells(person: Employee, values: Fields) {
  if (person.wageColumns != null) {
    const split: WageColumns = JSON.parse(person.wageColumns)
    if (!wageColumnsMatch(split, {
      bruttoarbeitslohn: person.gross, lohnsteuer: person.withheld ?? null, solidaritaetszuschlag: person.solidaritaetszuschlag ?? null,
      kirchensteuer: person.kirchensteuer ?? null, kirchensteuerEhegatte: person.kirchensteuerEhegatte ?? null,
    })) return false
    const put = (c: WageColumn, offset: number) => {
      values[offset ? 'anlN.kz111Brutto' : 'anlN.kz110'] = grossWageOnForm(c.grossCents as Cents)
      for (const [kz, amount] of [[140, c.wageTaxCents], [150, c.soliCents], [142, c.churchCents], [144, c.spouseChurchCents]] as const) {
        if (amount != null) values['anlN.kz' + (kz + offset)] = Math.floor(amount / 100) + ',' + String(amount % 100).padStart(2, '0')
      }
    }
    if (split.regularClass != null) values['anlN.kz168'] = String(split.regularClass)
    if (split.regular.grossCents > 0) put(split.regular, 0)
    put(split.additional, 1)
    return true
  }
  values['anlN.kz110'] = grossWageOnForm(exactCentsFromText(person.gross))
  // Aggregate values remain available for returns without an allocation.
  const taxes = { kz140: person.withheld, kz150: person.solidaritaetszuschlag, kz142: person.kirchensteuer, kz144: person.kirchensteuerEhegatte }
  for (const [key, amount] of Object.entries(taxes)) {
    if (!amount || !/^\d+(?:\.\d{1,2})?$/.test(amount)) continue
    const [euros, cents = ''] = amount.split('.')
    values['anlN.' + key] = euros + ',' + cents.padEnd(2, '0')
  }
  return true
}

/** One Anlage N. A Grenzgänger's commute is in their Anlage N-Gre unless they changed employer (ADR-0079). */
export function anlageNValues(person: Employee, steuernummer: string | null, missing: string[] = []): Fields {
  const values: Fields = {}
  if (!taxCells(person, values)) missing.push(person.role === 'A' ? 'anlageNKlassen' : 'anlageNKlassenB')
  values[`anlN.person${person.role}`] = true
  if (person.commute?.homeOfficeDays) {
    const field = person.commute.otherWorkplaceAvailable === false ? 'anlN.kz336' : 'anlN.kz335'
    values[field] = String(person.commute.homeOfficeDays)
  }
  const ways = waysInAnlageN(person.commute, person.chSalaryCertificate)
  if (ways) Object.assign(values, commuteValues(person.commute, 'anlN', ways))
  addLifeSituationWorkExpenses(values, 'anlN', person.lifeSituations)
  return Object.assign(values, formHeader('anlN', person, steuernummer))
}

/** Person A's Anlage N goes onto the main set; once Person B has a German wage each spouse gets an instance. */
export function employmentSection(facts: PrintoutFacts): Section {
  const missing: string[] = []
  const { profile } = facts
  const wages = germanWages(facts)
  if (wages.a === null && facts.wageColumns != null) missing.push('anlageNKlassen')
  if (wages.b === null && jointPersonB(facts)?.wageColumns != null) missing.push('anlageNKlassenB')
  const a: Employee | null =
    wages.a === null
      ? null
      : {
          role: 'A',
          gross: wages.a,
          wageColumns: facts.wageColumns,
          withheld: facts.lohnsteuer,
          solidaritaetszuschlag: facts.solidaritaetszuschlag,
          kirchensteuer: facts.kirchensteuer,
          kirchensteuerEhegatte: facts.kirchensteuerEhegatte,
          lastName: profile.lastName,
          firstName: profile.firstName,
          commute: facts.commute,
          chSalaryCertificate: facts.chSalaryCertificate,
          lifeSituations: facts.lifeSituations,
        }
  if (wages.b === null) return a ? { values: anlageNValues(a, profile.steuernummer, missing), ...(missing.length ? { missing } : {}) } : missing.length ? { missing } : {}
  const b = jointPersonB(facts)
  const nB: Employee = {
    role: 'B',
    gross: wages.b,
    wageColumns: b?.wageColumns,
    withheld: b?.lohnsteuer,
    solidaritaetszuschlag: b?.solidaritaetszuschlag,
    kirchensteuer: b?.kirchensteuer,
    kirchensteuerEhegatte: b?.kirchensteuerEhegatte,
    lastName: b?.lastName,
    firstName: b?.firstName,
    commute: b?.commute,
    chSalaryCertificate: b?.chSalaryCertificate,
    lifeSituations: b?.lifeSituations,
  }
  const instances: FieldValues[] = [...(a ? [anlageNValues(a, profile.steuernummer, missing)] : []), anlageNValues(nB, profile.steuernummer, missing)]
  return { instances: { 'anlage-n': instances }, ...(missing.length ? { missing } : {}) }
}
