// Sections of the main form, the provision annex and the household annex: Hauptvordruck ESt 1 A,
// Anlage Vorsorgeaufwand / Sonderausgaben / AV, Haushaltsnahe Aufwendungen & agB.
import { amountFromAnswer, formatEuro, isValidAnswer, AMOUNT_LATER, type Answers } from '@steuereule/core'
import type { LinkResponseDto, LstbResponseDto, MasterDataResponseDto } from '@steuereule/api-client'
import { copyOf, provisionRows } from './liveFormRows'
import type { GlassFormRow, GlassFormSection, GlassLiveValues, GlassRowContext } from './glassFormTypes'
import { GLASS_SECTION_TITLES } from '../../documents/officialFormNames'

function paidAmount(answers: Answers): number | null {
  const paid = answers['vorauszahlungen-betrag']
  if (answers['vorauszahlungen-gate'] !== 'Ja' || !paid || paid === AMOUNT_LATER) return null
  return isValidAnswer('vorauszahlungen-betrag', paid) ? Number(paid) : null
}

/** 1. Hauptvordruck ESt 1 A */
export function est1aSection(
  md: MasterDataResponseDto | null,
  linkData: LinkResponseDto | null,
  answers: Answers,
  answersB: Answers,
  { isJoint, partnerName, tr, prov }: GlassRowContext,
): GlassFormSection | null {
  const est1aRows: GlassFormRow[] = []
  if (md?.wohnort || md?.strasse) {
    est1aRows.push({
      id: 'est1a-adresse',
      line: 'Zeilen 8–14',
      label: tr('ausdruck.glasErklaerung.vordruck.est1a.adresse'),
      value: [md.strasse, md.hausnummer, md.plz, md.wohnort].filter(Boolean).join(' '),
      person: 'A',
      provenanceLabel: prov('stammdaten', 'wohnort'),
      screen: 'stammdaten',
      field: 'wohnort',
    })
  }
  if (md?.familienstand) {
    est1aRows.push({
      id: 'est1a-familienstand',
      line: 'Zeile 18',
      label: tr('ausdruck.glasErklaerung.vordruck.est1a.familienstand'),
      value: md.familienstand === 'verheiratet' ? tr('ausdruck.glasErklaerung.vordruck.est1a.verheiratet') : md.familienstand,
      person: isJoint ? 'gemeinsam' : 'A',
      provenanceLabel: prov('stammdaten', 'familienstand'),
      screen: 'stammdaten',
      field: 'familienstand',
    })
  }
  if (isJoint) {
    est1aRows.push({
      id: 'est1a-veranlagung',
      line: 'Zeilen 19–24',
      label: tr('ausdruck.glasErklaerung.vordruck.est1a.veranlagung', { partner: partnerName }),
      value: [linkData?.personB?.firstName, linkData?.personB?.lastName, linkData?.personB?.beruf]
        .filter(Boolean)
        .join(' · ') || tr('ausdruck.glasErklaerung.vordruck.est1a.gemeinsam'),
      person: 'gemeinsam',
      provenanceLabel: prov('kopplung', 'filingType'),
      screen: 'stammdaten',
      field: 'familienstand',
    })
  }
  if (md?.iban) {
    est1aRows.push({
      id: 'est1a-iban',
      line: 'Zeilen 31–36',
      label: tr('ausdruck.glasErklaerung.vordruck.est1a.iban'),
      value: md.iban,
      person: isJoint ? 'gemeinsam' : 'A',
      provenanceLabel: prov('stammdaten', 'iban'),
      screen: 'stammdaten',
      field: 'iban',
    })
  }
  const lohnersatzA = amountFromAnswer(answers['lohnersatz-betrag'])
  if (lohnersatzA !== null && lohnersatzA > 0) {
    est1aRows.push({
      id: 'est1a-lohnersatz-a',
      line: 'Zeile 43 (Kz 120)',
      label: tr('ausdruck.glasErklaerung.vordruck.est1a.lohnersatzA'),
      value: formatEuro(lohnersatzA),
      person: 'A',
      provenanceLabel: prov('interview', 'lohnersatz-betrag'),
      screen: 'interview',
      field: 'lohnersatz-betrag',
    })
  }
  const lohnersatzB = amountFromAnswer(answersB['lohnersatz-betrag'])
  if (lohnersatzB !== null && lohnersatzB > 0) {
    est1aRows.push({
      id: 'est1a-lohnersatz-b',
      line: 'Zeile 43 (Kz 121)',
      label: tr('ausdruck.glasErklaerung.vordruck.est1a.lohnersatzB', { partner: partnerName }),
      value: formatEuro(lohnersatzB),
      person: 'B',
      provenanceLabel: prov('interview', 'lohnersatz-betrag'),
      screen: 'interview',
      field: 'lohnersatz-betrag',
    })
  }
  const vorauszahlungen = paidAmount(answers)
  if (vorauszahlungen !== null && vorauszahlungen > 0) {
    est1aRows.push({
      id: 'est1a-vorauszahlungen',
      line: 'Anrechnung (§ 36)',
      label: tr('ausdruck.glasErklaerung.vordruck.est1a.vorauszahlungen'),
      value: formatEuro(vorauszahlungen),
      person: isJoint ? 'gemeinsam' : 'A',
      provenanceLabel: prov('interview', 'vorauszahlungen-betrag'),
      screen: 'interview',
      field: 'vorauszahlungen-betrag',
    })
  }
  if (est1aRows.length === 0) return null
  return {
    formId: 'est1a',
    title: GLASS_SECTION_TITLES.est1a,
    subtitle: tr('ausdruck.glasErklaerung.vordruck.est1a.untertitel'),
    rows: est1aRows,
  }
}

/** 4. Anlage Vorsorgeaufwand, Sonderausgaben & AV */
export function vorsorgeSection(
  lstb: LstbResponseDto | null,
  lstbB: LstbResponseDto | null,
  answers: Answers,
  live: GlassLiveValues,
  { year, isJoint, partnerName, tr, prov }: GlassRowContext,
): GlassFormSection | null {
  const vorsorgeRows: GlassFormRow[] = []
  if (lstb?.sozialversicherung.kind === 'erfasst' && lstb.sozialversicherung.value !== undefined) {
    vorsorgeRows.push({
      id: 'vorsorge-sv-a',
      line: 'Vorsorge Z. 12–28',
      label: tr('ausdruck.glasErklaerung.vordruck.vorsorge.svA'),
      value: formatEuro(lstb.sozialversicherung.value),
      person: 'A',
      provenanceLabel: prov('lstb', 'sozialversicherung'),
      screen: 'lstb',
      field: 'sozialversicherung',
    })
  }
  if (isJoint && lstbB?.sozialversicherung.kind === 'erfasst' && lstbB.sozialversicherung.value !== undefined) {
    vorsorgeRows.push({
      id: 'vorsorge-sv-b',
      line: 'Vorsorge Z. 12–28 (B)',
      label: tr('ausdruck.glasErklaerung.vordruck.vorsorge.svB', { partner: partnerName }),
      value: formatEuro(lstbB.sozialversicherung.value),
      person: 'B',
      provenanceLabel: prov('lstb', 'sozialversicherung'),
      screen: 'lstb',
      field: 'sozialversicherung',
    })
  }
  // Self-paid insurance as the Anlage Vorsorgeaufwand prints it, for both persons; the interview's own
  // amount only while there are no printed values.
  const provisionCopy = copyOf(live.forms, 'anlage-vorsorgeaufwand', null)
  if (provisionCopy) vorsorgeRows.push(...provisionRows(provisionCopy, isJoint, { year, tr, prov }))
  const kvPv = amountFromAnswer(answers['kv-pv-betrag'])
  if (!live.hasLive && kvPv !== null && kvPv > 0) {
    vorsorgeRows.push({
      id: 'vorsorge-kv-a',
      line: 'Vorsorge Z. 16–28',
      label: tr('ausdruck.glasErklaerung.vordruck.vorsorge.kv'),
      value: formatEuro(kvPv),
      person: 'A',
      provenanceLabel: prov('interview', 'kv-pv-betrag'),
      screen: 'interview',
      field: 'kv-pv-betrag',
    })
  }
  const spenden = amountFromAnswer(answers['spenden-betrag'])
  if (spenden !== null && spenden > 0) {
    vorsorgeRows.push({
      id: 'sonderausgaben-spenden',
      line: 'Sonderausgaben Z. 5',
      label: tr('ausdruck.glasErklaerung.vordruck.vorsorge.spenden'),
      value: formatEuro(spenden),
      person: isJoint ? 'gemeinsam' : 'A',
      provenanceLabel: prov('interview', 'spenden-betrag'),
      screen: 'interview',
      field: 'spenden-betrag',
    })
  }
  const riester = amountFromAnswer(answers['riester-betrag'])
  if (riester !== null && riester > 0) {
    vorsorgeRows.push({
      id: 'anlageAV-riester',
      line: 'Anlage AV Z. 10',
      label: tr('ausdruck.glasErklaerung.vordruck.vorsorge.riester'),
      value: formatEuro(riester),
      person: 'A',
      provenanceLabel: prov('interview', 'riester-betrag'),
      screen: 'interview',
      field: 'riester-betrag',
    })
  }
  if (vorsorgeRows.length === 0) return null
  return {
    formId: 'vorsorgeSonderausgaben',
    title: GLASS_SECTION_TITLES.vorsorgeSonderausgaben,
    subtitle: tr('ausdruck.glasErklaerung.vordruck.vorsorge.untertitel'),
    rows: vorsorgeRows,
  }
}

/** 9. Haushaltsnahe Aufwendungen & Außergewöhnliche Belastungen */
export function haushaltSection(answers: Answers, { isJoint, tr, prov }: GlassRowContext): GlassFormSection | null {
  const haushaltRows: GlassFormRow[] = []
  const handwerker = amountFromAnswer(answers['haushalt-handwerker-betrag'])
  const dienstleistung = amountFromAnswer(answers['haushalt-dienstleistung-betrag'])
  const minijob = amountFromAnswer(answers['haushalt-minijob-betrag'])
  const krankheit = amountFromAnswer(answers['gesundheit-betrag'])

  if (handwerker !== null && handwerker > 0) {
    haushaltRows.push({
      id: 'haushalt-handwerker',
      line: 'Haushalt Zeile 6 (Kz 212)',
      label: tr('ausdruck.glasErklaerung.vordruck.haushalt.handwerker'),
      value: formatEuro(handwerker),
      person: isJoint ? 'gemeinsam' : 'A',
      provenanceLabel: prov('interview', 'haushalt-handwerker-betrag'),
      screen: 'interview',
      field: 'haushalt-handwerker-betrag',
    })
  }
  if (dienstleistung !== null && dienstleistung > 0) {
    haushaltRows.push({
      id: 'haushalt-dienstleistung',
      line: 'Haushalt Zeile 5 (Kz 210)',
      label: tr('ausdruck.glasErklaerung.vordruck.haushalt.dienstleistung'),
      value: formatEuro(dienstleistung),
      person: isJoint ? 'gemeinsam' : 'A',
      provenanceLabel: prov('interview', 'haushalt-dienstleistung-betrag'),
      screen: 'interview',
      field: 'haushalt-dienstleistung-betrag',
    })
  }
  if (minijob !== null && minijob > 0) {
    haushaltRows.push({
      id: 'haushalt-minijob',
      line: 'Haushalt Zeile 4 (Kz 202)',
      label: tr('ausdruck.glasErklaerung.vordruck.haushalt.minijob'),
      value: formatEuro(minijob),
      person: isJoint ? 'gemeinsam' : 'A',
      provenanceLabel: prov('interview', 'haushalt-minijob-betrag'),
      screen: 'interview',
      field: 'haushalt-minijob-betrag',
    })
  }
  if (krankheit !== null && krankheit > 0) {
    haushaltRows.push({
      id: 'agb-krankheit',
      line: 'Anlage agB Zeile 13',
      label: tr('ausdruck.glasErklaerung.vordruck.haushalt.krankheit'),
      value: formatEuro(krankheit),
      person: isJoint ? 'gemeinsam' : 'A',
      provenanceLabel: prov('interview', 'gesundheit-betrag'),
      screen: 'interview',
      field: 'gesundheit-betrag',
    })
  }
  if (haushaltRows.length === 0) return null
  return {
    formId: 'haushaltAgb',
    title: GLASS_SECTION_TITLES.haushaltAgb,
    subtitle: tr('ausdruck.glasErklaerung.vordruck.haushalt.untertitel'),
    rows: haushaltRows,
  }
}
