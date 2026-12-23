export const ENTRY = /eintrag|übernimm|übernehm|speicher|einsetz|erfass/i

export const BENEFIT = /\b(?:krankentage?geld|ktg)\b/i
const NO_OFFICE = /\b(?:kein(?:e|en)?|ohne)\s+(?:home[- ]?office[- ]?(?:abzug|pauschale)|tagespauschale)\b|(?:home[- ]?office[- ]?(?:abzug|pauschale)|tagespauschale)\s+nicht\b/i

export function excludesOfficeAllowance(message: string): boolean {
  return NO_OFFICE.test(message)
}

// Only a stated payment and a request for evidence. A premium, a question about who
// was paid, or a request to change a return must not become an assertion of payment.
export function benefitEnquiry(message: string): string | null {
  if (!BENEFIT.test(message) || !/\b(?:was fehlt|welche (?:unterlagen|belege|nachweise|angaben|informationen))\b/i.test(message)) return null
  if (/\b(?:ausdruck|drucken|erklärung|steuerfrei|versteuern|prämie|oder)\b/i.test(message) || ENTRY.test(message.replace(/nichts eintragen/gi, ''))) return null
  const recipients = message.split(/[.!;\n]/).flatMap(sentence => {
    const payment = /^person ([ab]) hat (?:krankentage?geld|ktg) (?:erhalten|bekommen|ausgezahlt bekommen)$/i.exec(sentence.trim().replace(/\s+/g, ' '))
    return payment ? [payment[1]!.toUpperCase()] : []
  })
  return recipients.length === 1 ? recipients[0]! : null
}
