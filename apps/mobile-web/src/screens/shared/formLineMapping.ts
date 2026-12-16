import { appResources, APP_NS } from '../../i18n/resources'
// German by design: the names and line references of the official BMF Vordrucke ("Anlage N · Zeile 41 (Kz 310
// Berufsverbände)") as the printed forms carry them. The tax office only knows these German forms and lines, so
// the app names them the same way in every language (i18n/germanCopy.test.tsx lists this module as deliberately
// German).
import type { Screen } from '@steuereule/core'

export interface FormLineInfo {
  readonly form: string
  readonly line?: string | undefined
  readonly label: string
}

/**
 * Maps any field of the return (from Eulen-Entwürfe, Provenance, or masks) to its official BMF
 * Vordruck and line / Kennziffer („Glas-Erklärung“, UX review H2).
 */
export function formLineForField(screen: Screen, field?: string): FormLineInfo {
  const f = field?.trim() ?? ''

  switch (screen) {
    case 'lstb':
      return wageCertificateLine(f)

    case 'commute':
      return commuteLine(f)

    case 'chLohnausweis':
      return swissWageLine(f)

    case 'interview':
      return interviewLine(f)

    case 'kapital':
      return { form: 'Anlage KAP', line: 'Zeilen 7–51', label: 'Anlage KAP · Zeilen 7–51' }

    case 'vermietung':
      return rentalLine(f)

    case 'kind':
      return childLine(f)

    case 'rente':
      return { form: 'Anlage R', line: 'Zeilen 4–10', label: 'Anlage R · Zeilen 4–10' }

    case 'profil':
    case 'stammdaten':
    case 'kopplung':
      return { form: 'ESt 1 A', line: 'Zeilen 8–36', label: 'Hauptvordruck ESt 1 A · Zeilen 8–36' }

    case 'assessment':
      return { form: 'Bescheidprüfung', label: 'Steuerbescheid-Abgleich' }
    // A booking draft of the self-employed (ADR-0101 §18): it lands in the EÜR or the Bilanz.
    case 'buchung':
      return { form: 'Anlage EÜR', label: 'Buchung · Anlage EÜR bzw. Bilanz' }
    // The Vorauszahlungsbescheid is no form of the return: its amounts are paid, and credited in the assessment.
    case 'vorauszahlung':
      return { form: 'Vorauszahlungsbescheid', label: 'Vorauszahlungsbescheid (§ 37 EStG)' }
  }
}

export interface AcroFieldJumpTarget {
  readonly screen: Screen
  readonly field?: string | undefined
  readonly person?: 'A' | 'B' | undefined
  readonly label: string
}

/**
 * Reverse mapping from an official BMF AcroForm field name (`est1a.*`, `anlN.*`, `anlNGre.*`,
 * `anlKind.*`, `anlV.*`, `anlKap.*`, `anlVor.*`, `anlSo.*`, `anlAgB.*`, `anlHha.*`,
 * `anlAv.*`, `anlR.*` — the ids of apps/api/src/printout/felder-*.json) to the input mask and field the Power-User jumps to on click.
 */
export function maskTargetForAcroField(acroFieldId: string, year?: number, language = 'de'): AcroFieldJumpTarget {
  const cleanId = acroFieldId.split('#')[0] ?? acroFieldId
  const [prefix, key = ''] = cleanId.split('.')

  if (prefix === 'anlN' || prefix === 'anlNGre') {
    const commute = commuteTarget(prefix, key, year, language)
    if (commute) return commute
  }
  switch (prefix) {
    case 'est1a':
      return mainFormTarget(key)

    case 'anlN':
      return employmentTarget(key, year, language)

    case 'anlNGre':
      return swissWageTarget(key, year)

    case 'anlKind':
      return childTarget(key)

    case 'anlV':
      return rentalTarget(key)

    case 'anlKap':
      return { screen: 'kapital', field: 'kapitalertraege', label: `Anlage KAP · ${key}` }

    case 'anlR':
      return { screen: 'rente', field: 'jahresbetrag', label: `Anlage R · ${key}` }

    case 'anlVor':
      return { screen: 'lstb', field: 'sozialversicherung', label: `Anlage Vorsorgeaufwand · ${key}` }

    case 'anlSo':
      return { screen: 'interview', field: 'spenden-betrag', label: `Anlage Sonderausgaben · ${key}` }

    case 'anlAv':
      return { screen: 'interview', field: 'riester-eigenbeitrag', label: `Anlage AV · ${key}` }

    case 'anlHha':
      return { screen: 'interview', field: 'haushalt-handwerker-betrag', label: `Anlage Haushaltsnahe Aufwendungen · ${key}` }

    case 'anlAgB':
      return { screen: 'interview', field: 'gesundheit-betrag', label: `Anlage Außerg. Belastungen · ${key}` }

    default:
      return { screen: 'stammdaten', label: cleanId }
  }
}

function wageCertificateLine(f: string): FormLineInfo {
  if (f === 'bruttoarbeitslohn') {
    return { form: 'Anlage N', line: 'Zeile 6 (Kz 110)', label: 'Anlage N · Zeile 6 (Kz 110)' }
  }
  if (f === 'lohnsteuer') {
    return { form: 'Anlage N', line: 'Zeile 7 (Kz 140)', label: 'Anlage N · Zeile 7 (Kz 140)' }
  }
  if (f === 'solidaritaetszuschlag') {
    return { form: 'Anlage N', line: 'Zeile 8 (Kz 150)', label: 'Anlage N · Zeile 8 (Kz 150)' }
  }
  if (f === 'kirchensteuer' || f === 'kirchensteuerEhegatte') {
    return { form: 'Anlage N', line: 'Zeilen 9–10', label: 'Anlage N · Zeilen 9–10' }
  }
  if (f === 'sozialversicherung' || f === 'steuerfreierAgZuschussKvPv') {
    return { form: 'Anlage Vorsorgeaufwand', line: 'Zeilen 12–28', label: 'Anlage Vorsorgeaufwand · Zeilen 12–28' }
  }
  return { form: 'Anlage N', line: 'Zeilen 6–10', label: 'Anlage N · Zeilen 6–10' }
}

function commuteLine(f: string): FormLineInfo {
  if (f === 'homeOfficeDays') {
    return { form: 'Anlage N', line: 'Zeile 45 (Kz 335)', label: 'Anlage N · Zeile 45 (Homeoffice)' }
  }
  if (f === 'professionalBodiesEur' || f === 'professionalBodiesNote') {
    return { form: 'Anlage N', line: 'Zeile 41 (Kz 310)', label: 'Anlage N · Zeile 41 (Berufsverbände)' }
  }
  if (f === 'workEquipmentEur' || f === 'workEquipmentNote') {
    return { form: 'Anlage N', line: 'Zeilen 42–43', label: 'Anlage N · Zeilen 42–43 (Arbeitsmittel)' }
  }
  if (f === 'accountFeesEur' || f === 'otherWorkExpensesEur' || f === 'otherWorkExpensesNote') {
    return { form: 'Anlage N', line: 'Zeilen 46–48', label: 'Anlage N · Zeilen 46–48 (Werbungskosten)' }
  }
  return { form: 'Anlage N', line: 'Zeilen 31–39', label: 'Anlage N · Zeilen 31–39 (Arbeitsweg)' }
}

// The AcroForm ids stay stable while the printed line moves between years.
// A card without a year uses the official caption or code, never a guessed line.
export function swissWageLine(f: string, year?: number): FormLineInfo {
  const form = 'Anlage N-Gre'
  const known = year !== undefined && [2022, 2023, 2024, 2025].includes(year)
  const info = (title: string, row?: number): FormLineInfo => {
    const line = known && row ? 'Zeile ' + (year === 2025 ? row : row - 1) : title
    return { form, line, label: form + ' · ' + (line === title ? title : line + ' (' + title + ')') }
  }
  if (f === 'krankenkasseChf') {
    const line = 'Kz 333/334 oder 433/434'
    return { form: 'Anlage Vorsorgeaufwand', line, label: 'Anlage Vorsorgeaufwand · Grundversicherung (' + line + ')' }
  }
  if (f === 'withholdingTaxChf' || f === 'quellensteuer') {
    const number = year === 2022 ? 23 : year === 2025 ? 25 : 24
    const line = known ? 'Zeile ' + number + ' (Kz 135)' : 'Kz 135'
    return { form, line, label: form + ' · ' + line + ' (Quellensteuer)' }
  }
  if (f === 'grossWageChf' || f === 'bruttolohn-total') return info('Bruttoarbeitslohn', 6)
  if (f === 'familienzulagenChf') return info('Familienzulagen', 8)
  if (f === 'steuerfreiesKrankentaggeldChf') return info('Steuerfreies Krankentaggeld', 9)
  if (f === 'steuerfreiesUnfalltaggeldChf') return info('SUVA-Geld', 10)
  if (f.startsWith('krankentaggeld') || f.startsWith('nbuv')) return info('Versicherungsprämien')
  if (f === 'ahvContributionsChf' || f === 'ahv-beitraege' || f.startsWith('pkArbeit') || f === 'berufliche-vorsorge') return info('Vorsorge CH')
  return info('Schweizer Lohnausweis')
}

function interviewLine(f: string): FormLineInfo {
  if (f === 'spenden' || f === 'spenden-betrag') {
    return { form: 'Anlage Sonderausgaben', line: 'Zeile 5', label: 'Anlage Sonderausgaben · Zeile 5' }
  }
  if (f.startsWith('kv-') || f === 'pv-betrag') {
    return { form: 'Anlage Vorsorgeaufwand', line: 'Zeilen 16–28', label: 'Anlage Vorsorgeaufwand · Zeilen 16–28' }
  }
  if (f.startsWith('riester')) {
    return { form: 'Anlage AV', line: 'Zeilen 4–20', label: 'Anlage AV · Zeilen 4–20' }
  }
  if (f === 'fortbildung' || f === 'fortbildung-kosten') {
    return { form: 'Anlage N', line: 'Kz 330', label: 'Anlage N · Kz 330 (Fortbildung)' }
  }
  if (f === 'umzug' || f === 'umzug-kosten') {
    return { form: 'Anlage N', line: 'Zeile 48', label: 'Anlage N · Zeile 48 (Umzugskosten)' }
  }
  if (f === 'dhf' || f === 'dhf-miete') {
    return { form: 'Anlage N-DHF', line: 'Zeilen 4–25', label: 'Anlage N · Doppelte Haushaltsführung' }
  }
  if (f === 'abfindung' || f === 'abfindung-betrag') {
    return { form: 'Anlage N', line: 'Zeilen 17–18', label: 'Anlage N · Zeilen 17–18 (Abfindung)' }
  }
  if (f === 'lohnersatz' || f === 'lohnersatz-betrag') {
    return { form: 'ESt 1 A', line: 'Zeile 43 (Kz 120)', label: 'Hauptvordruck ESt 1 A · Zeile 43' }
  }
  if (f.startsWith('haushalt-')) {
    return { form: 'Anlage Haushaltsnahe Aufwendungen', line: 'Zeilen 4–6', label: 'Anlage Haushaltsnahe Aufwendungen · Zeilen 4–6' }
  }
  if (f.startsWith('gesundheit-')) {
    return { form: 'Anlage Außergewöhnliche Belastungen', line: 'Zeile 13', label: 'Anlage Außerg. Belastungen · Zeile 13' }
  }
  if (f.startsWith('ae-')) {
    return { form: 'Anlage Kind', line: 'Zeilen 44–49', label: 'Anlage Kind · Zeilen 44–49 (Alleinerziehend)' }
  }
  if (f.startsWith('vorauszahlungen-')) {
    return { form: 'ESt 1 A', line: 'Anrechnung (§ 36 EStG)', label: 'Steuerabrechnung · Vorauszahlungen' }
  }
  if (f === 'ch-wohnsitz' || f === 'ch-nichtrueckkehrtage') {
    return { form: 'Anlage N-Gre', line: 'Zeile 5', label: 'Anlage N-Gre · Zeile 5 (60-Tage-Regel)' }
  }
  if (f === 'homeoffice' || f === 'weg' || f === 'tage') {
    return { form: 'Anlage N', line: 'Zeilen 31–45', label: 'Anlage N · Zeilen 31–45' }
  }
  if (f === 'kap-depot' || f === 'einkuenfte') {
    return { form: 'Anlage KAP / V', line: 'Zeilen 7–51', label: 'Anlage KAP / Anlage V' }
  }
  return { form: 'ESt 1 A', label: 'Hauptvordruck ESt 1 A' }
}

function rentalLine(f: string): FormLineInfo {
  if (f === 'mieteinnahmen') {
    return { form: 'Anlage V', line: 'Zeile 9', label: 'Anlage V · Zeile 9 (Kaltmiete)' }
  }
  if (f === 'umlagen') {
    return { form: 'Anlage V', line: 'Zeile 13', label: 'Anlage V · Zeile 13 (Umlagen)' }
  }
  if (f === 'anschaffungskosten' || f === 'baujahr' || f === 'depreciationAsLastYear') {
    return { form: 'Anlage V', line: 'Zeile 33', label: 'Anlage V · Zeile 33 (Gebäude-AfA)' }
  }
  if (f === 'schuldzinsen') {
    return { form: 'Anlage V', line: 'Zeile 37', label: 'Anlage V · Zeile 37 (Schuldzinsen)' }
  }
  if (f === 'werbungskosten') {
    return { form: 'Anlage V', line: 'Zeilen 46–50', label: 'Anlage V · Zeilen 46–50 (Werbungskosten)' }
  }
  if (f === 'anteilA') {
    return { form: 'Anlage V', line: 'Zeile 86', label: 'Anlage V · Zeile 86 (Miteigentumsanteil)' }
  }
  return { form: 'Anlage V', line: 'Zeilen 4–50', label: 'Anlage V · Zeilen 4–50' }
}

function childLine(f: string): FormLineInfo {
  if (f.startsWith('childcare')) {
    return { form: 'Anlage Kind', line: 'Zeile 67 (Kz 51)', label: 'Anlage Kind · Zeile 67 (Kinderbetreuung)' }
  }
  if (f === 'healthBasicEur' || f === 'careEur' || f === 'healthInsuranceAbroad') {
    return { form: 'Anlage Kind', line: 'Zeilen 31–37', label: 'Anlage Kind · Zeilen 31–37 (KV/PV Kind)' }
  }
  if (f === 'childBenefitClaimEur' || f === 'swissFamilyAllowanceEur' || f === 'childBenefitAllowanceFrom') {
    return { form: 'Anlage Kind', line: 'Zeile 6', label: 'Anlage Kind · Zeile 6 (Kindergeld / Zulage)' }
  }
  return { form: 'Anlage Kind', line: 'Zeilen 4–18', label: 'Anlage Kind · Zeilen 4–18' }
}

function mainFormTarget(key: string): AcroFieldJumpTarget {
  if (key.endsWith('B') || key === 'zusammenveranlagung' || key === 'einzelveranlagung') {
    return { screen: 'stammdaten', field: 'familienstand', person: 'B', label: `Hauptvordruck ESt 1 A · ${key}` }
  }
  if (key.startsWith('iban') || key.startsWith('kontoinhaber')) {
    return { screen: 'stammdaten', field: 'iban', person: 'A', label: 'Hauptvordruck ESt 1 A · Bankverbindung' }
  }
  if (key === 'steuernummer' || key === 'idnr' || key === 'name' || key === 'vorname') {
    return { screen: 'profil', field: key, person: 'A', label: `Hauptvordruck ESt 1 A · ${key}` }
  }
  return { screen: 'stammdaten', field: key, person: 'A', label: `Hauptvordruck ESt 1 A · ${key}` }
}

// Only years with verified form layouts have a printed line number.
export function homeOfficeLine(year: number | undefined, abroad: boolean, ordinary: boolean): number | null {
  if (!year || year < 2022 || year > 2025) return null
  if (year === 2022) return ordinary ? (abroad ? 41 : 45) : null
  return (abroad ? 53 : year === 2025 ? 58 : 61) + (ordinary ? 0 : 1)
}

function commuteTarget(prefix: 'anlN' | 'anlNGre', key: string, year: number | undefined, language: string): AcroFieldJumpTarget | null {
  const labels = appResources[language.startsWith('en') ? 'en' : 'de'][APP_NS].commuteForm
  const labelFor = (id: `commuteForm.${keyof typeof labels}`) => labels[id.slice('commuteForm.'.length) as keyof typeof labels]
  const abroad = prefix === 'anlNGre'
  const form = abroad ? 'Anlage N-Gre' : 'Anlage N'
  if (key === 'kz335' || key === 'kz336') {
    const number = homeOfficeLine(year, abroad, key === 'kz335')
    const line = number === null ? '' : labelFor('commuteForm.line') + ' ' + number + ' · '
    return { screen: 'commute', field: 'homeOfficeDays', label: `${form} · ${line}${labelFor('commuteForm.home')} (Kz ${key.slice(2)})` }
  }
  const index = ['kz110Tage','kz111','kz112','kz130Tage','kz131','kz132'].indexOf(key)
  if (index < 0) return null
  const offset = index % 3
  const second = index >= 3
  const line = year === 2022 ? (second ? 36 : 35) : (abroad ? 34 : year === 2025 ? 29 : 32) + offset + (second ? 8 : 0)
  const fields = second ? ['secondTravelDays','secondOneWayKm','secondTransport'] : ['travelDays','oneWayKm','transport']
  const label = [labelFor('commuteForm.days'), labelFor('commuteForm.distance'), labelFor('commuteForm.car')][offset]
  return { screen: 'commute', field: fields[offset], label: `${form} · ${year && year >= 2022 && year <= 2025 ? labelFor('commuteForm.line') + ' ' + line + ' · ' : ''}${label} (Kz ${key.slice(2, 5)})` }
}

type WageTitle = keyof typeof appResources.de[typeof APP_NS]['wageForm']
const WAGE_TARGETS: Record<string, readonly [string, number, `wageForm.${WageTitle}`]> = {
  kz168: ['wageColumns', 4, 'wageForm.class'], kz110: ['bruttoarbeitslohn', 5, 'wageForm.gross'], kz111Brutto: ['wageColumns', 5, 'wageForm.gross'],
  kz140: ['lohnsteuer', 6, 'wageForm.tax'], kz141: ['wageColumns', 6, 'wageForm.tax'], kz150: ['solidaritaetszuschlag', 7, 'wageForm.soli'],
  kz151: ['wageColumns', 7, 'wageForm.soli'], kz142: ['kirchensteuer', 8, 'wageForm.church'], kz143: ['wageColumns', 8, 'wageForm.church'],
  kz144: ['kirchensteuerEhegatte', 9, 'wageForm.spouse'], kz145: ['wageColumns', 9, 'wageForm.spouse'],
}

function employmentTarget(key: string, year: number | undefined, language: string): AcroFieldJumpTarget {
  const wage = Object.hasOwn(WAGE_TARGETS, key) ? WAGE_TARGETS[key] : undefined
  if (wage) {
    const [field, base, title] = wage
    const copy = appResources[language.startsWith('en') ? 'en' : 'de'][APP_NS]
    const line = year && year >= 2022 && year <= 2025 ? ' · ' + copy.commuteForm.line + ' ' + (year === 2022 ? base + 1 : base) : ''
    return { screen: 'lstb', field, label: `Anlage N${line} (Kz ${key.slice(2, 5)} ${copy.wageForm[title.slice('wageForm.'.length) as WageTitle]})` }
  }
  if (key === 'kz335' || key.toLowerCase().includes('homeoffice')) {
    return { screen: 'commute', field: 'homeOfficeDays', label: 'Anlage N · Zeile 45 (Kz 335 Homeoffice-Tage)' }
  }
  if (key === 'kz310') {
    return { screen: 'commute', field: 'professionalBodiesEur', label: 'Anlage N · Zeile 41 (Kz 310 Berufsverbände)' }
  }
  if (key.startsWith('z42') || key.startsWith('z43')) {
    return { screen: 'commute', field: 'workEquipmentEur', label: 'Anlage N · Zeilen 42–43 (Arbeitsmittel)' }
  }
  if (key === 'kz330') {
    return { screen: 'interview', field: 'fortbildung-kosten', label: 'Anlage N · Fortbildungskosten (Kz 330)' }
  }
  if (key.startsWith('z46') || key === 'fortbildung') {
    return { screen: 'interview', field: 'fortbildung-kosten', label: 'Anlage N · Kz 330 (Fortbildungskosten)' }
  }
  if (key.startsWith('z48')) {
    return { screen: 'interview', field: 'umzug-kosten', label: 'Anlage N · Zeile 48 (Weitere Werbungskosten)' }
  }
  if (key.startsWith('weg') || key.startsWith('kz11') || key.startsWith('kz13')) {
    return { screen: 'commute', field: 'oneWayKm', label: 'Anlage N · Zeilen 31–39 (Entfernungspauschale)' }
  }
  return { screen: 'lstb', field: 'bruttoarbeitslohn', label: `Anlage N · ${key}` }
}

const swissSources: Readonly<Record<string, string>> = {
  kz169: 'withholdingTaxChf', // previously used by the preview
  kz135: 'withholdingTaxChf', z25: 'withholdingTaxChf',
  z8: 'familienzulagenChf', z9: 'steuerfreiesKrankentaggeldChf', z10: 'steuerfreiesUnfalltaggeldChf',
  z18: 'krankentaggeldChf', z19: 'nbuvArbeitgeberChf', z20: 'pkArbeitgeberGesamtChf',
  z80: 'krankentaggeldChf', z81: 'nbuvArbeitgeberChf', z82: 'ahvContributionsChf',
  z83: 'ahvContributionsChf', z84: 'pkArbeitnehmerChf', z86: 'ahvContributionsChf', z87: 'pkArbeitgeberChf',
  z93: 'ahvContributionsChf', z94: 'krankentaggeldChf',
  z95Arbeitgeber: 'krankentaggeldArbeitgeberProzent', z95Arbeitnehmer: 'krankentaggeldArbeitgeberProzent',
  z96Arbeitgeber: 'krankentaggeldArbeitgeberChf', z96Arbeitnehmer: 'krankentaggeldChf',
  z97Arbeitgeber: 'nbuvArbeitgeberProzent', z97Arbeitnehmer: 'nbuvArbeitgeberProzent',
  z98Arbeitgeber: 'nbuvArbeitgeberChf', z98Arbeitnehmer: 'ahvContributionsChf',
}

function swissWageTarget(key: string, year?: number): AcroFieldJumpTarget {
  const source = key.replace(/(?:Eur|Chf)$/, '')
  const field = Object.hasOwn(swissSources, source) ? swissSources[source]! : 'grossWageChf'
  return { screen: 'chLohnausweis', field, label: swissWageLine(field, year).label }
}

function childTarget(key: string): AcroFieldJumpTarget {
  if (key.startsWith('z67') || key.startsWith('kz51')) {
    return { screen: 'kind', field: 'childcareEur', label: 'Anlage Kind · Zeile 67 (Kinderbetreuungskosten)' }
  }
  if (key.startsWith('kz3') || key.startsWith('kz89')) {
    return { screen: 'kind', field: 'healthBasicEur', label: 'Anlage Kind · Zeilen 31–37 (KV/PV Kind)' }
  }
  if (key.startsWith('kz4')) {
    return { screen: 'interview', field: 'ae-weitere-person', label: 'Anlage Kind · Zeilen 44–49 (Entlastungsbetrag Alleinerziehende)' }
  }
  if (key === 'kindergeld' || key.startsWith('z6')) {
    return { screen: 'kind', field: 'childBenefitClaimEur', label: 'Anlage Kind · Zeile 6 (Kindergeld / Familienzulage)' }
  }
  return { screen: 'kind', field: 'firstName', label: `Anlage Kind · ${key}` }
}

function rentalTarget(key: string): AcroFieldJumpTarget {
  if (key.includes('Miete') || key === 'kz01' || key === 'z32Einnahmen') {
    return { screen: 'vermietung', field: 'mieteinnahmen', label: 'Anlage V · Zeile 9 / 13 (Mieteinnahmen)' }
  }
  if (key.startsWith('z33') || key === 'kz30') {
    return { screen: 'vermietung', field: 'anschaffungskosten', label: 'Anlage V · Zeile 33 (Gebäude-AfA)' }
  }
  if (key.startsWith('z37') || key === 'kz37') {
    return { screen: 'vermietung', field: 'schuldzinsen', label: 'Anlage V · Zeile 37 (Schuldzinsen)' }
  }
  if (key.startsWith('z80') || key === 'kz49' || key === 'werbungskostenSumme') {
    return { screen: 'vermietung', field: 'werbungskosten', label: 'Anlage V · Werbungskosten' }
  }
  return { screen: 'vermietung', field: 'strasse', label: `Anlage V · ${key}` }
}
