import { homeOfficeLine } from '../../documents/formLineMapping'
// Sections of employment income: Anlage N (Werbungskosten included) and Anlage N-Gre (Grenzgänger Schweiz).
import { missingHomeOfficeWorkplace, homeOfficeAllowance, amountFromAnswer, formatEuro, formatEuroCents, type Answers } from '@steuereule/core'
import type { ChSalaryCertificateResponseDto, CommuteResponseDto, LstbResponseDto } from '@steuereule/api-client'
import { anlageNWorkRows, copyOf, nGreRows as nGreRowsOf } from './liveFormRows'
import { liveRowContextOf, type GlassFormRow, type GlassFormSection, type GlassLiveValues, type GlassRowContext } from './glassFormTypes'
import { formatNumberIn, GERMAN } from '../../i18n/localeFormat'
import { swissWageLine } from '../../documents/formLineMapping'
import { GLASS_SECTION_TITLES } from '../../documents/officialFormNames'

/** Every way behind the year's allowance: after a change of job the first one alone would mislead („0 km“). */
export const waysKm = (inputs: { oneWayKm?: number | null; secondOneWayKm?: number | null }): string =>
  [inputs.oneWayKm, inputs.secondOneWayKm].filter((km): km is number => km != null).map((km) => `${km} km`).join(' + ')

/** 2. Anlage N (Angestellte & Werbungskosten) */
export function anlageNSection(
  data: {
    readonly lstb: LstbResponseDto | null
    readonly lstbB: LstbResponseDto | null
    readonly commute: CommuteResponseDto | null
    readonly commuteB: CommuteResponseDto | null
    readonly answers: Answers
  },
  live: GlassLiveValues,
  ctx: GlassRowContext,
): GlassFormSection | null {
  const { lstb, lstbB, commute, commuteB, answers } = data
  const { isJoint, partnerName, tr, prov } = ctx
  const persons: readonly ('A' | 'B')[] = isJoint ? ['A', 'B'] : ['A']
  const anlageNRows: GlassFormRow[] = []

  const hasSplit = (person: 'A' | 'B') => live.hasLive && copyOf(live.forms, 'anlage-n', person)?.values['anlN.kz111Brutto'] != null
  const addWageCertificates = () => {
    if (!hasSplit('A') && lstb?.bruttoarbeitslohn.kind === 'erfasst' && lstb.bruttoarbeitslohn.value !== undefined) {
      anlageNRows.push({
        id: 'anlageN-brutto-a',
        line: `Zeile ${ctx.year === 2022 ? 6 : 5} (Kz 110)`,
        label: tr('ausdruck.glasErklaerung.vordruck.n.bruttoA'),
        value: formatEuro(Math.floor(lstb.bruttoarbeitslohn.value)),
        person: 'A',
        provenanceLabel: prov('lstb', 'bruttoarbeitslohn'),
        screen: 'lstb',
        field: 'bruttoarbeitslohn',
      })
    }
    if (!hasSplit('A') && lstb?.lohnsteuer.kind === 'erfasst' && lstb.lohnsteuer.value !== undefined) {
      anlageNRows.push({
        id: 'anlageN-lst-a',
        line: `Zeile ${ctx.year === 2022 ? 7 : 6} (Kz 140)`,
        label: tr('ausdruck.glasErklaerung.vordruck.n.lstA'),
        value: Number.isInteger(lstb.lohnsteuer.value) ? formatEuro(lstb.lohnsteuer.value) : formatEuroCents(lstb.lohnsteuer.value),
        person: 'A',
        provenanceLabel: prov('lstb', 'lohnsteuer'),
        screen: 'lstb',
        field: 'lohnsteuer',
      })
    }
    if (isJoint && !hasSplit('B') && lstbB?.bruttoarbeitslohn.kind === 'erfasst' && lstbB.bruttoarbeitslohn.value !== undefined) {
      anlageNRows.push({
        id: 'anlageN-brutto-b',
        line: `Zeile ${ctx.year === 2022 ? 6 : 5} (Kz 110, Person B)`,
        label: tr('ausdruck.glasErklaerung.vordruck.n.bruttoB', { partner: partnerName }),
        value: formatEuro(Math.floor(lstbB.bruttoarbeitslohn.value)),
        person: 'B',
        provenanceLabel: prov('lstb', 'bruttoarbeitslohn'),
        screen: 'lstb',
        field: 'bruttoarbeitslohn',
      })
    }
    if (isJoint && !hasSplit('B') && lstbB?.lohnsteuer.kind === 'erfasst' && lstbB.lohnsteuer.value !== undefined) {
      anlageNRows.push({
        id: 'anlageN-lst-b',
        line: `Zeile ${ctx.year === 2022 ? 7 : 6} (Kz 140, Person B)`,
        label: tr('ausdruck.glasErklaerung.vordruck.n.lstB', { partner: partnerName }),
        value: Number.isInteger(lstbB.lohnsteuer.value) ? formatEuro(lstbB.lohnsteuer.value) : formatEuroCents(lstbB.lohnsteuer.value),
        person: 'B',
        provenanceLabel: prov('lstb', 'lohnsteuer'),
        screen: 'lstb',
        field: 'lohnsteuer',
      })
    }
  }
  addWageCertificates()
  // The ways and the further Werbungskosten stand on the form the printout puts them on (Anlage N or
  // N-Gre); only without printed values are they named from the commute mask, under Anlage N.
  const commuteFromMask = live.settled && !live.hasLive
  if (live.hasLive) {
    for (const person of persons) {
      const copy = copyOf(live.forms, 'anlage-n', person)
      if (copy) anlageNRows.push(...anlageNWorkRows(copy, liveRowContextOf(ctx, person)))
    }
  }
  if (commuteFromMask && commute?.inputs && commute.commuterAllowance != null && commute.commuterAllowance > 0) {
    anlageNRows.push({
      id: 'anlageN-weg-a',
      line: 'Zeilen 31–39',
      label: tr('ausdruck.glasErklaerung.vordruck.n.wegA', { wege: waysKm(commute.inputs), tage: commute.workdays?.commuteDays ?? 0 }),
      value: formatEuro(commute.commuterAllowance),
      person: 'A',
      provenanceLabel: prov('commute', 'oneWayKm'),
      screen: 'commute',
      field: 'oneWayKm',
    })
  }
  const addDomesticHomeOffice = () => {
    for (const person of persons) {
      const inputs = (person === 'A' ? commute : commuteB)?.inputs
      if (!inputs?.homeOfficeDays || inputs.claimHomeOffice === false) continue
      const abroad = copyOf(live.forms, 'anlage-n-gre', person)?.values
      if (abroad?.['anlNGre.kz335'] || abroad?.['anlNGre.kz336']) continue
      const ordinary = ctx.year === 2022 || inputs.otherWorkplaceAvailable !== false
      const line = homeOfficeLine(ctx.year, false, ordinary)
      anlageNRows.push({
        id: `anlageN-ho-${person.toLowerCase()}`,
        line: missingHomeOfficeWorkplace(ctx.year, inputs)
          ? tr('arbeitstage.arbeitsplatzOffen')
          : line === null ? `Kz ${ordinary ? 335 : 336}` : `Zeile ${line} (Kz ${ordinary ? 335 : 336})`,
        label: tr('ausdruck.glasErklaerung.vordruck.n.homeoffice', { tage: inputs.homeOfficeDays }),
        value: formatEuro(homeOfficeAllowance(ctx.year, inputs.homeOfficeDays)),
        person,
        provenanceLabel: prov('commute', 'homeOfficeDays'),
        screen: 'commute',
        field: 'homeOfficeDays',
      })
    }
  }
  addDomesticHomeOffice()
  if (commuteFromMask && commute?.inputs?.workEquipmentEur && commute.inputs.workEquipmentEur > 0) {
    anlageNRows.push({
      id: 'anlageN-arbeitsmittel-a',
      line: 'Zeilen 42–43',
      label: tr('ausdruck.glasErklaerung.vordruck.n.arbeitsmittel'),
      value: formatEuro(commute.inputs.workEquipmentEur),
      person: 'A',
      provenanceLabel: prov('commute', 'workEquipmentEur'),
      screen: 'commute',
      field: 'workEquipmentEur',
    })
  }
  if (commuteFromMask && isJoint && commuteB?.inputs && commuteB.commuterAllowance != null && commuteB.commuterAllowance > 0) {
    anlageNRows.push({
      id: 'anlageN-weg-b',
      line: 'Zeilen 31–39 (Person B)',
      label: tr('ausdruck.glasErklaerung.vordruck.n.wegB', { partner: partnerName, wege: waysKm(commuteB.inputs) }),
      value: formatEuro(commuteB.commuterAllowance),
      person: 'B',
      provenanceLabel: prov('commute', 'oneWayKm'),
      screen: 'commute',
      field: 'oneWayKm',
    })
  }
  const addInterviewExpenses = () => {
    const fortbildung = amountFromAnswer(answers['fortbildung-kosten'])
    if (!live.hasLive && fortbildung !== null && fortbildung > 0) {
      anlageNRows.push({
        id: 'anlageN-fortbildung',
        line: 'Kz 330',
        label: tr('ausdruck.glasErklaerung.vordruck.n.fortbildung'),
        value: formatEuro(fortbildung),
        person: 'A',
        provenanceLabel: prov('interview', 'fortbildung-kosten'),
        screen: 'interview',
        field: 'fortbildung-kosten',
      })
    }
    const umzug = amountFromAnswer(answers['umzug-kosten'])
    if (!live.hasLive && umzug !== null && umzug > 0) {
      anlageNRows.push({
        id: 'anlageN-umzug',
        line: 'Zeile 48',
        label: tr('ausdruck.glasErklaerung.vordruck.n.umzug'),
        value: formatEuro(umzug),
        person: 'A',
        provenanceLabel: prov('interview', 'umzug-kosten'),
        screen: 'interview',
        field: 'umzug-kosten',
      })
    }
    const dhfMiete = amountFromAnswer(answers['dhf-miete'])
    if (dhfMiete !== null && dhfMiete > 0) {
      anlageNRows.push({
        id: 'anlageN-dhf',
        line: 'Anlage N-DHF',
        label: tr('ausdruck.glasErklaerung.vordruck.n.dhf'),
        value: `${formatEuro(dhfMiete)} / Monat`,
        person: 'A',
        provenanceLabel: prov('interview', 'dhf-miete'),
        screen: 'interview',
        field: 'dhf-miete',
      })
    }
  }
  addInterviewExpenses()
  if (anlageNRows.length === 0) return null
  return {
    formId: 'anlageN',
    title: GLASS_SECTION_TITLES.anlageN,
    subtitle: tr('ausdruck.glasErklaerung.vordruck.n.untertitel'),
    rows: anlageNRows,
  }
}

/** 3. Anlage N-Gre (Grenzgänger Schweiz) */
export function nGreSection(
  ch: ChSalaryCertificateResponseDto | null,
  chB: ChSalaryCertificateResponseDto | null,
  live: GlassLiveValues,
  ctx: GlassRowContext,
): GlassFormSection | null {
  const { isJoint, partnerName, tr, prov } = ctx
  const nGreRows: GlassFormRow[] = []
  // The printed Anlage N-Gre of each person; while the printout has none for a person (the Lohnausweis is
  // incomplete, or there are no printed values at all), the figures recorded from the Lohnausweis stand in.
  const nGreCopyA = copyOf(live.forms, 'anlage-n-gre', 'A')
  const nGreCopyB = isJoint ? copyOf(live.forms, 'anlage-n-gre', 'B') : null
  if (nGreCopyA) nGreRows.push(...nGreRowsOf(nGreCopyA, liveRowContextOf(ctx, 'A')))
  if (nGreCopyB) nGreRows.push(...nGreRowsOf(nGreCopyB, liveRowContextOf(ctx, 'B')))
  const addCrossBorderHomeOffice = () => {
    for (const [person, copy] of [['A', nGreCopyA], ['B', nGreCopyB]] as const) {
      const ordinary = copy?.values['anlNGre.kz335']
      const days = Number(ordinary ?? copy?.values['anlNGre.kz336'])
      if (!Number.isInteger(days) || days <= 0) continue
      const line = homeOfficeLine(ctx.year, true, !!ordinary)
      nGreRows.push({
        id: 'ngre-ho-' + person.toLowerCase(), person,
        line: line === null ? `Kz ${ordinary ? 335 : 336}` : `Zeile ${line} (Kz ${ordinary ? 335 : 336})`,
        label: tr('ausdruck.glasErklaerung.vordruck.n.homeoffice', { tage: days }),
        value: formatEuro(homeOfficeAllowance(ctx.year, days)),
        provenanceLabel: prov('commute', 'homeOfficeDays'), screen: 'commute', field: 'homeOfficeDays',
      })
    }
  }
  addCrossBorderHomeOffice()
  const chGrossA = nGreCopyA ? undefined : ch?.fields.find((f) => f.id === 'bruttolohn-total')
  const chQstA = nGreCopyA ? undefined : ch?.fields.find((f) => f.id === 'quellensteuer')
  const chAhvA = nGreCopyA ? undefined : ch?.fields.find((f) => f.id === 'ahv-beitraege')

  if (chGrossA?.kind === 'erfasst' && chGrossA.value !== undefined) {
    nGreRows.push({
      id: 'ngre-brutto-a',
      line: swissWageLine('grossWageChf', ctx.year).line!,
      label: tr('ausdruck.glasErklaerung.vordruck.nGre.bruttoA', { kurs: ch?.exchangeRate ? tr('ausdruck.glasErklaerung.vordruck.nGre.kurs', { kurs: ch.exchangeRate.rate }) : '' }),
      value: `${formatNumberIn(GERMAN, chGrossA.value)} CHF`,
      person: 'A',
      provenanceLabel: prov('chLohnausweis', 'grossWageChf'),
      screen: 'chLohnausweis',
      field: 'grossWageChf',
    })
  }
  if (chQstA?.kind === 'erfasst' && chQstA.value !== undefined) {
    nGreRows.push({
      id: 'ngre-qst-a',
      line: swissWageLine('withholdingTaxChf', ctx.year).line!,
      label: tr('ausdruck.glasErklaerung.vordruck.nGre.qstA'),
      value: `${formatNumberIn(GERMAN, chQstA.value)} CHF`,
      person: 'A',
      provenanceLabel: prov('chLohnausweis', 'withholdingTaxChf'),
      screen: 'chLohnausweis',
      field: 'withholdingTaxChf',
    })
  }
  if (chAhvA?.kind === 'erfasst' && chAhvA.value !== undefined) {
    nGreRows.push({
      id: 'ngre-ahv-a',
      line: swissWageLine('ahvContributionsChf', ctx.year).line!,
      label: tr('ausdruck.glasErklaerung.vordruck.nGre.ahv'),
      value: `${formatNumberIn(GERMAN, chAhvA.value)} CHF`,
      person: 'A',
      provenanceLabel: prov('chLohnausweis', 'ahvContributionsChf'),
      screen: 'chLohnausweis',
      field: 'ahvContributionsChf',
    })
  }
  const addPartnerWages = () => {
    if (isJoint && chB && !nGreCopyB) {
      const chGrossB = chB.fields.find((f) => f.id === 'bruttolohn-total')
      const chQstB = chB.fields.find((f) => f.id === 'quellensteuer')
      if (chGrossB?.kind === 'erfasst' && chGrossB.value !== undefined) {
        nGreRows.push({
          id: 'ngre-brutto-b',
          line: swissWageLine('grossWageChf', ctx.year).line!,
          label: tr('ausdruck.glasErklaerung.vordruck.nGre.bruttoB', { partner: partnerName }),
          value: `${formatNumberIn(GERMAN, chGrossB.value)} CHF`,
          person: 'B',
          provenanceLabel: prov('chLohnausweis', 'grossWageChf'),
          screen: 'chLohnausweis',
          field: 'grossWageChf',
        })
      }
      if (chQstB?.kind === 'erfasst' && chQstB.value !== undefined) {
        nGreRows.push({
          id: 'ngre-qst-b',
          line: swissWageLine('withholdingTaxChf', ctx.year).line!,
          label: tr('ausdruck.glasErklaerung.vordruck.nGre.qstB', { partner: partnerName }),
          value: `${formatNumberIn(GERMAN, chQstB.value)} CHF`,
          person: 'B',
          provenanceLabel: prov('chLohnausweis', 'withholdingTaxChf'),
          screen: 'chLohnausweis',
          field: 'withholdingTaxChf',
        })
      }
    }
  }
  addPartnerWages()
  if (nGreRows.length === 0) return null
  return {
    formId: 'anlageNGre',
    title: GLASS_SECTION_TITLES.anlageNGre,
    subtitle: tr('ausdruck.glasErklaerung.vordruck.nGre.untertitel'),
    rows: nGreRows,
  }
}
