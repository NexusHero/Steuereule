// The one place that names an Intl locale (enforced by locale-format.architecture.test.tsx). Numbers,
// amounts and dates in the app's own text follow the language the user chose; figures that copy a
// German form (the printout, ELSTER, the history's German units) pass `GERMAN` on purpose.

/** The language of figures that copy a German official form and stay German in every app language. */
export const GERMAN = 'de'

/** The Intl locale of an app language: German as written in Germany, English as in Britain (`1,234.5`, `31/12/2026`). */
export function intlLocale(language: string): 'de-DE' | 'en-GB' {
  return language.startsWith('en') ? 'en-GB' : 'de-DE'
}

/** A number in the app language: `1.234,5` in German, `1,234.5` in English. */
export function formatNumberIn(language: string, n: number, options?: Intl.NumberFormatOptions): string {
  return n.toLocaleString(intlLocale(language), options)
}

/** Attach the exact two digits after grouping the integral part, including near MAX_SAFE_INTEGER. */
export function formatMinorIn(language: string, whole: number, fraction: string): string {
  const format = new Intl.NumberFormat(intlLocale(language), { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return format.formatToParts(whole).map(part => part.type === 'fraction' ? fraction.padEnd(2, '0') : part.value).join('')
}

/** An amount of money in the app language with its currency sign: `34,99 €` in German, `€34.99` in English. */
export function formatMoneyIn(language: string, amount: number, currency: string, options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(intlLocale(language), { ...options, style: 'currency', currency: currency.toUpperCase() }).format(amount)
}

/** A calendar date in the app language: `31.12.2026` in German, `31/12/2026` in English (options as Intl takes them). */
export function formatDateIn(language: string, date: Date, options?: Intl.DateTimeFormatOptions): string {
  return date.toLocaleDateString(intlLocale(language), options)
}
