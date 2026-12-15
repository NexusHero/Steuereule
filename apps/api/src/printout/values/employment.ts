// Anlage N: the German wage, the commute and the further Werbungskosten of each employed person.
import type { FieldValues } from '../form-renderer.js'
import type { ChSalaryCertificateFacts, CommuteFacts, LifeSituationFacts, PrintoutFacts } from './facts.js'
import { addLifeSituationWorkExpenses } from './life-situations.js'
import { formHeader, germanWages, jointPersonB, type Fields, type Section } from './section.js'
import { commuteValues, waysInAnlageN } from './work-expenses.js'

interface Employee {
  readonly role: 'A' | 'B'
  readonly gross: string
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

/** One Anlage N. A Grenzgänger's commute is in their Anlage N-Gre unless they changed employer (ADR-0079). */
export function anlageNValues(person: Employee, steuernummer: string | null): Fields {
  const values: Fields = { 'anlN.kz110': person.gross, [`anlN.person${person.role}`]: true }
  // Column for classes I–V. Keep a recorded zero distinct from a missing line.
  const taxes = { kz140: person.withheld, kz150: person.solidaritaetszuschlag, kz142: person.kirchensteuer, kz144: person.kirchensteuerEhegatte }
  for (const [key, amount] of Object.entries(taxes)) {
    if (!amount || !/^\d+(?:\.\d{1,2})?$/.test(amount)) continue
    const [euros, cents = ''] = amount.split('.')
    values['anlN.' + key] = euros + ',' + cents.padEnd(2, '0')
  }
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
  const { profile } = facts
  const wages = germanWages(facts)
  const a: Employee | null =
    wages.a === null
      ? null
      : {
          role: 'A',
          gross: wages.a,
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
  if (wages.b === null) return a ? { values: anlageNValues(a, profile.steuernummer) } : {}
  const b = jointPersonB(facts)
  const nB: Employee = {
    role: 'B',
    gross: wages.b,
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
  const instances: FieldValues[] = [...(a ? [anlageNValues(a, profile.steuernummer)] : []), anlageNValues(nB, profile.steuernummer)]
  return { instances: { 'anlage-n': instances } }
}
