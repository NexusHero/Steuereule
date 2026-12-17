import { ADVISOR_LEGAL_SOURCES, N_GRE_SOURCES_CHECKED_ON, LEGAL_SOURCES_CHECKED_ON } from '@steuereule/core'
import { Injectable } from '@nestjs/common'
import { INCOME_TYPES, type IncomeType, type OwlSourceId, type KiPort, type AiProposal } from '@steuereule/core'

export const KI_PORT = Symbol('KI_PORT')

export interface LegalSourceEntry {
  readonly id: string
  readonly paragraph: string
  readonly legalStatusDate: string
  readonly translation: string
  readonly url: string
}

function catalogEntry(id: OwlSourceId): LegalSourceEntry {
  const { paragraph, legalStatusDate, summary, url } = ADVISOR_LEGAL_SOURCES[id]
  return { id, paragraph, legalStatusDate, translation: summary, url }
}

export const LEGAL_SOURCES: Readonly<Record<OwlSourceId, LegalSourceEntry>> = {
  'estg-4-5-6b': catalogEntry('estg-4-5-6b'),
  'estg-4-4': catalogEntry('estg-4-4'),
  'estg-11-1': catalogEntry('estg-11-1'),
  'estg-2': catalogEntry('estg-2'),
  'estg-41b': catalogEntry('estg-41b'),
  'estg-19': catalogEntry('estg-19'),
  'estg-22': catalogEntry('estg-22'),
  'estg-10a': catalogEntry('estg-10a'),
  'estg-32b': catalogEntry('estg-32b'),
  'estg-34': catalogEntry('estg-34'),
  'estg-10': catalogEntry('estg-10'),
  'estg-18-1-1': catalogEntry('estg-18-1-1'),
  'estg-4-5-6c': {
    ...catalogEntry('estg-4-5-6c'),
    paragraph: '§ 4 Abs. 5 Satz 1 Nr. 6c EStG',
    legalStatusDate: '01.01.2025',
  },
  'estg-9-1': {
    id: 'estg-9-1',
    paragraph: '§ 9 Abs. 1 Satz 1 EStG',
    legalStatusDate: '01.01.2025',
    translation:
      'Werbungskosten sind Aufwendungen zur Erwerbung, Sicherung und Erhaltung der Einnahmen — dazu gehören Fortbildungen im ausgeübten Beruf.',
    url: 'https://www.gesetze-im-internet.de/estg/__9.html',
  },
  'estg-9-1-6': {
    id: 'estg-9-1-6',
    paragraph: '§ 9 Abs. 1 Satz 3 Nr. 6 und 7 EStG',
    legalStatusDate: '01.01.2025',
    translation:
      'Aufwendungen für Arbeitsmittel, etwa Werkzeuge und typische Berufskleidung, sind Werbungskosten; Arbeitsmittel bis 800 € netto können sofort voll abgezogen werden.',
    url: 'https://www.gesetze-im-internet.de/estg/__9.html',
  },
  'estg-9-4a': {
    id: 'estg-9-4a',
    paragraph: '§ 9 Abs. 4a EStG',
    legalStatusDate: '01.01.2025',
    translation:
      'Bei einer beruflichen Auswärtstätigkeit gelten Verpflegungspauschalen: 14 € bei mehr als 8 Stunden Abwesenheit, 28 € für jeden vollen Kalendertag.',
    url: 'https://www.gesetze-im-internet.de/estg/__9.html',
  },
  'estg-9-6': {
    id: 'estg-9-6',
    paragraph: '§ 9 Abs. 6 EStG',
    legalStatusDate: '01.01.2025',
    translation:
      'Kosten einer Erstausbildung oder eines Erststudiums sind nur Werbungskosten, wenn sie im Rahmen eines Dienstverhältnisses stattfinden; eine Zweitausbildung ist voll als Werbungskosten abziehbar.',
    url: 'https://www.gesetze-im-internet.de/estg/__9.html',
  },
  'estg-3c-1': {
    id: 'estg-3c-1',
    paragraph: '§ 3c Abs. 1 EStG',
    legalStatusDate: N_GRE_SOURCES_CHECKED_ON,
    translation: 'Bei steuerfrei erstatteten Kosten ist der unmittelbar damit zusammenhängende Anteil grundsätzlich nicht abziehbar.',
    url: 'https://www.gesetze-im-internet.de/estg/__3c.html',
  },
  'estg-9-1-4a': {
    id: 'estg-9-1-4a',
    paragraph: '§ 9 Abs. 1 Satz 3 Nr. 4a EStG',
    legalStatusDate: '01.01.2025',
    translation:
      'Fahrten im Rahmen einer beruflichen Auswärtstätigkeit – etwa zu einer Fortbildung außerhalb der ersten Tätigkeitsstätte – sind mit 0,30 € je gefahrenem Kilometer (Hin- und Rückfahrt) als Werbungskosten abziehbar.',
    url: 'https://www.gesetze-im-internet.de/estg/__9.html',
  },
  'estg-10b': {
    id: 'estg-10b',
    paragraph: '§ 10b Abs. 1 EStG',
    legalStatusDate: '01.01.2025',
    translation:
      'Zuwendungen (Spenden und Mitgliedsbeiträge) zur Förderung steuerbegünstigter Zwecke können insgesamt bis zu 20 % des Gesamtbetrags der Einkünfte als Sonderausgaben abgezogen werden.',
    url: 'https://www.gesetze-im-internet.de/estg/__10b.html',
  },
  'estg-10-1-5': {
    id: 'estg-10-1-5',
    paragraph: '§ 10 Abs. 1 Nr. 5 EStG',
    legalStatusDate: '01.01.2025',
    translation:
      'Kinderbetreuungskosten für Kinder bis zum 14. Lebensjahr sind in Höhe von 80 % der Aufwendungen, höchstens 4.800 € je Kind und Jahr, als Sonderausgaben abziehbar.',
    url: 'https://www.gesetze-im-internet.de/estg/__10.html',
  },
  'estg-32': {
    id: 'estg-32',
    paragraph: '§ 32 Abs. 6 EStG',
    legalStatusDate: '01.01.2025',
    translation:
      'Für jedes zu berücksichtigende Kind wird der Kinderfreibetrag samt Freibetrag für den Betreuungs- und Erziehungs- oder Ausbildungsbedarf (2025: 9.600 € bei Zusammenveranlagung) von Amts wegen mit dem Kindergeld verglichen (Günstigerprüfung).',
    url: 'https://www.gesetze-im-internet.de/estg/__32.html',
  },
  'estg-35a': {
    id: 'estg-35a',
    paragraph: '§ 35a Abs. 3 EStG',
    legalStatusDate: LEGAL_SOURCES_CHECKED_ON,
    translation:
      'Für Handwerkerleistungen im Haushalt ermäßigt sich die Steuer um 20 % der Arbeitskosten (mit Umsatzsteuer), höchstens 1.200 € im Jahr; Material zählt nicht, gefördertes ist ausgeschlossen.',
    url: 'https://www.gesetze-im-internet.de/estg/__35a.html',
  },
  'estg-10-1-3': {
    id: 'estg-10-1-3',
    paragraph: '§ 10 Abs. 1 Nr. 3 EStG',
    legalStatusDate: LEGAL_SOURCES_CHECKED_ON,
    translation:
      'Beiträge zur Basis-Krankenversicherung (auch die Schweizer Grundversicherung) sind voll als Sonderausgaben abziehbar; die Prämien eines Kindes zählen bei den Eltern.',
    url: 'https://www.gesetze-im-internet.de/estg/__10.html',
  },
  'estg-33': {
    id: 'estg-33',
    paragraph: '§ 33 EStG',
    legalStatusDate: '14.11.2026',
    translation:
      'Selbst getragene Krankheitskosten (Arzt, Zahnarzt, Brille, Medikamente auf Rezept) sind außergewöhnliche Belastungen über der zumutbaren Belastung; eine Schönheitsoperation ohne medizinische Notwendigkeit zählt nicht.',
    url: 'https://www.gesetze-im-internet.de/estg/__33.html',
  },
  'ao-355': {
    id: 'ao-355',
    paragraph: '§ 355 Abs. 1 AO',
    legalStatusDate: '01.01.2025',
    translation:
      'Der Einspruch gegen einen Steuerbescheid ist innerhalb eines Monats nach Bekanntgabe des Verwaltungsakts einzulegen.',
    url: 'https://www.gesetze-im-internet.de/ao_1977/__355.html',
  },
  'estg-4-3': {
    id: 'estg-4-3',
    paragraph: '§ 4 Abs. 3 Satz 1 EStG',
    legalStatusDate: '01.01.2025',
    translation:
      'Steuerpflichtige, die nicht zu Büchern verpflichtet sind, können als Gewinn den Überschuss der Betriebseinnahmen über die Betriebsausgaben ansetzen.',
    url: 'https://www.gesetze-im-internet.de/estg/__4.html',
  },
  'estg-22a': {
    id: 'estg-22a',
    paragraph: '§ 22a Abs. 1 EStG',
    legalStatusDate: '01.01.2025',
    translation: 'Die Träger der Renten melden der Finanzverwaltung jährlich die gezahlten Leistungen und den Beginn der Rente.',
    url: 'https://www.gesetze-im-internet.de/estg/__22a.html',
  },
  'estg-45a': {
    id: 'estg-45a',
    paragraph: '§ 45a Abs. 2 EStG',
    legalStatusDate: '01.01.2025',
    translation: 'Die auszahlende Stelle bescheinigt dem Gläubiger der Kapitalerträge die Erträge und die einbehaltene Kapitalertragsteuer.',
    url: 'https://www.gesetze-im-internet.de/estg/__45a.html',
  },
  'estg-37': {
    id: 'estg-37',
    paragraph: '§ 37 Abs. 1 und 3 EStG',
    legalStatusDate: '01.01.2025',
    translation:
      'Vorauszahlungen auf die Einkommensteuer sind am 10. März, 10. Juni, 10. September und 10. Dezember zu entrichten; das Finanzamt setzt sie durch Bescheid fest und kann sie anpassen.',
    url: 'https://www.gesetze-im-internet.de/estg/__37.html',
  },
}

const IBAN_REGEX = /\b[A-Z]{2}\d{2}(?:[\s.-]?[A-Z0-9]{4}){3,7}(?:[\s.-]?[A-Z0-9]{1,4})?\b|\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b/i
const TAX_ID_REGEX = /\b\d{2}[\s.-]?\d{3}[\s.-]?\d{3}[\s.-]?\d{3}\b|\b\d{3}[\s.-]?\d{3}[\s.-]?\d{3}[\s.-]?\d{2}\b|\b\d{11}\b/
// German and English spellings: payloads carry the code's English names, older records the German ones.
const PERSON_KEYS = new Set([
  'firstName',
  'lastName',
  'vorname',
  'nachname',
  'steuerId',
  'taxId',
  'idnr',
  'iban',
  'strasse',
  'street',
  'telefon',
  'phone',
  'birthDate',
  'geburtsdatum',
  'email',
  'kontoinhaber',
])

function findPersonKey(value: unknown): string | null {
  if (typeof value !== 'object' || value === null) return null
  for (const [key, kind] of Object.entries(value)) {
    if (PERSON_KEYS.has(key)) return key
    const deeper = findPersonKey(kind)
    if (deeper) return deeper
  }
  return null
}

// Record ids (receipt UUIDs) are no personal data, but a UUID like `ab12cdef-3f4e-…` has the IBAN
// shape; they are blanked before the pattern checks (#450 P5: ~1 in 5 LStB scans failed on it).
const UUID_REGEX = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi

// The fingerprint of an owl hint is a hex hash, and one like `cc570711f2b86475` has the IBAN shape
// too (two letters, two digits, then enough characters). It is derived from the hint, not from the
// user: everyone who got the 2026 hint "Fortbildung ohne Fahrt" lost the chat to "IBAN detected"
// from that moment on (#476, found by playing a customer against the real model).
// Exactly the shape the core produces (16 lowercase hex characters): an IBAN is longer, so one that
// somehow ended up in such a field is still caught.
const FINGERPRINT_REGEX = /"fingerprint":"[0-9a-f]{16}"/g

export function checkPiiFree(payload: unknown): void {
  const serialized = JSON.stringify(payload).replace(UUID_REGEX, '<id>').replace(FINGERPRINT_REGEX, '"fingerprint":"<id>"')
  if (IBAN_REGEX.test(serialized)) {
    throw new Error('PII boundary violation: IBAN detected in KI payload.')
  }
  if (TAX_ID_REGEX.test(serialized)) {
    throw new Error('PII boundary violation: 11-digit Steuer-ID detected in KI payload.')
  }
  const key = findPersonKey(payload)
  if (key) {
    throw new Error(`PII boundary violation: forbidden personal field "${key}" in KI payload.`)
  }
}

export function validateAiProposal(raw: unknown): AiProposal {
  if (typeof raw !== 'object' || raw === null) {
    throw new Error('Invalid KiVorschlag: not an object.')
  }
  const obj = raw as Record<string, unknown>
  if (typeof obj.id !== 'string' || obj.id.trim().length === 0) {
    throw new Error('Invalid KiVorschlag: id must be a non-empty string.')
  }
  if (typeof obj.einkunftsart !== 'string' || !(INCOME_TYPES as readonly string[]).includes(obj.einkunftsart)) {
    throw new Error(`Invalid KiVorschlag: unknown einkunftsart "${String(obj.einkunftsart)}".`)
  }
  if (typeof obj.betrag !== 'number' || !Number.isInteger(obj.betrag) || obj.betrag < 0) {
    throw new Error('Invalid KiVorschlag: betrag must be a non-negative integer.')
  }
  if (obj.belegId !== undefined && typeof obj.belegId !== 'string') {
    throw new Error('Invalid KiVorschlag: belegId must be a string when present.')
  }
  return {
    id: obj.id,
    incomeType: obj.einkunftsart as IncomeType,
    amount: obj.betrag,
    ...(typeof obj.belegId === 'string' ? { receiptId: obj.belegId } : {}),
  }
}

/** The adapter behind KiPort. */
@Injectable()
export class RagKiAdapter implements KiPort {
  async proposeFromReceipt(receiptId: string): Promise<readonly AiProposal[]> {
    checkPiiFree({ belegId: receiptId })
    return []
  }

  async explainSource(sourceId: string): Promise<string> {
    if (!Object.hasOwn(LEGAL_SOURCES, sourceId)) throw new Error(`Unbekannte Rechtsquelle "${sourceId}".`)
    const entry = LEGAL_SOURCES[sourceId as OwlSourceId]
    return `${entry.translation} (${entry.paragraph}, Rechtsstand ${entry.legalStatusDate})`
  }
}
