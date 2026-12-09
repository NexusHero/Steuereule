// What a tool found, in a few words for the owl's line of thought. The app shows it after the
// tool's label ("Schlage im Steuerwissen nach: Kennzahlen je Steuerjahr"), so it never repeats the label.
// Built only from counts, amounts
// and fixed catalogue titles: never from text the model or the user wrote, so no personal data can
// slip into the step list.

const euro = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 })

const amount = (value: number): string => `${euro.format(Math.abs(Math.round(value)))} €`
const signed = (value: number): string => `${value < 0 ? '−' : '+'}${amount(value)}`
const num = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null)
const plural = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`

type Payload = Readonly<Record<string, unknown>>

const TEMPLATES: Readonly<Record<string, (payload: Payload) => string>> = {
  simulate_tax_delta: (p) => {
    const delta = num(p.deltaEur)
    return p.effect === 'computed' && delta !== null ? `${signed(delta)} Erstattung` : 'nicht berechenbar'
  },
  stage_field_draft: (p) => {
    const staged = (p.stagedAction ?? {}) as Payload
    const delta = num(staged.deltaEur)
    return staged.effect === 'computed' && delta !== null && delta !== 0 ? `fertig · ${signed(delta)} Erstattung` : 'fertig'
  },
  stage_booking_draft: (p) => (p.ok === true ? 'Buchung vorbereitet' : 'nicht vorbereitet'),
  propose_two_paths: () => 'zwei Wege',
  withdraw_draft: (p) => (p.ok === true ? 'zurückgezogen' : 'nichts zurückzuziehen'),
  ask_questions: (p) => plural(num(p.questions) ?? 0, 'Frage', 'Fragen'),
  ask_clarification: (p) => plural(Array.isArray(p.choices) ? p.choices.length : 0, 'Antwort', 'Antworten'),
  suggest_situation: () => 'vorgeschlagen',
  lookup_tax_knowledge: (p) => (typeof p.title === 'string' ? p.title : 'erledigt'),
  compute_income_tax: (p) => {
    const tax = num(p.incomeTaxEur)
    return tax !== null ? amount(tax) : 'erledigt'
  },
  compare_filing_types: (p) => {
    const saving = num(p.savingEur)
    if (p.outcome === 'joint' && saving !== null) return `zusammen spart ${amount(saving)}`
    if (p.outcome === 'separate' && saving !== null) return `einzeln spart ${amount(saving)}`
    return p.outcome === 'too_close' ? 'zu knapp für eine Aussage' : 'offen: Lohnersatz unbekannt'
  },
  compare_tax_classes: (p) => {
    const tax = num(p.annualTaxEur)
    return tax === null ? 'offen' : `gleiche Jahressteuer ${amount(tax)} in jeder Variante`
  },
  check_capital_taxation: (p) => {
    const saving = num(p.savingEur)
    if (p.outcome === 'personal' && saving !== null) return `persönlicher Satz spart ${amount(saving)}`
    if (p.outcome === 'flat_rate') return 'Abgeltungsteuer bleibt günstiger'
    return p.outcome === 'too_close' ? 'zu knapp für eine Aussage' : 'offen: Lohnersatz unbekannt'
  },
  check_holding_period: (p) => (p.taxable === true ? 'innerhalb der Frist' : 'steuerfrei'),
  check_rental_repairs: (p) => {
    const room = num(p.roomLeftEur)
    return p.exceeds === true ? 'Grenze überschritten' : room !== null ? `noch ${amount(room)} Platz` : 'unter der Grenze'
  },
  compute_gift_tax: (p) => {
    const tax = num(p.taxEur)
    return tax === null ? 'erledigt' : tax === 0 ? 'steuerfrei' : `${amount(tax)} Steuer`
  },
  check_small_business: (p) => (p.eligible === true ? 'Kleinunternehmer möglich' : 'Grenze überschritten'),
  estimate_trade_tax: (p) => {
    const tax = num(p.tradeTaxEur)
    return tax === null ? 'erledigt' : `${amount(tax)} Gewerbesteuer`
  },
  read_law_text: (p) => (typeof p.norm === 'string' ? p.norm : 'gelesen'),
  lookup_legal_source: (p) => {
    const source = (p.source ?? {}) as Payload
    return typeof source.paragraph === 'string' ? source.paragraph : 'erledigt'
  },
  plan_steps: (p) => plural(num(p.shown) ?? 0, 'Schritt', 'Schritte'),
  remember_note: (p) => (p.alreadyNoted === true ? 'war schon notiert' : 'gemerkt'),
  replace_note: () => 'aktualisiert',
  forget_note: () => 'entfernt',
  request_personal_data_consent: (p) => (p.alreadyGranted === true ? 'liegt schon vor' : 'Karte folgt unter der Antwort'),
  read_current_estimate: (p) => {
    const estimate = (p.estimate ?? {}) as Payload
    const result = (estimate.result ?? {}) as Payload
    const from = num(result.fromEur)
    const to = num(result.toEur)
    if (estimate.kind !== 'computed' || from === null || to === null) return 'noch nicht berechenbar'
    const word = to < 0 ? 'Nachzahlung' : 'Erstattung'
    return from === to ? `${amount(from)} ${word}` : `${amount(from)} bis ${amount(to)} ${word}`
  },
  read_history_analysis: (p) => {
    const years = Array.isArray(p.years) ? p.years.length : 0
    return years === 0 ? 'kein Jahr mit Bescheid' : plural(years, 'Jahr mit Bescheid', 'Jahre mit Bescheid')
  },
  read_year_preview: (p) => {
    const estimate = (p.estimate ?? {}) as Payload
    const result = (estimate.result ?? {}) as Payload
    const from = num(result.fromEur)
    const to = num(result.toEur)
    if (estimate.kind !== 'spanne' || from === null || to === null) return 'noch nicht berechenbar'
    const word = to < 0 ? 'Nachzahlung' : 'Erstattung'
    return from === to ? `Vorschau: ${amount(from)} ${word}` : `Vorschau: ${amount(from)} bis ${amount(to)} ${word}`
  },
  mark_interview_area: (p) => (p.status === 'not_applicable' ? 'trifft nicht zu' : p.status === 'open' ? 'wieder offen' : 'erledigt'),
}

/** The result line of one tool call; a refusal stays "nicht möglich", its reason goes to the model only. */
export function toolResultLine(tool: string, payload: Payload): string {
  if (payload.ok !== true) return 'nicht möglich'
  return TEMPLATES[tool]?.(payload) ?? 'erledigt'
}
