import type { TFunction } from 'i18next'

/** `2 Std. 15 Min.` for measured minutes. */
export function durationText(minutes: number, tr: TFunction): string {
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  if (hours === 0) return tr('verlauf.auswertung.dauerMinuten', { minuten: rest })
  return rest === 0 ? tr('verlauf.auswertung.dauerStunden', { stunden: hours }) : tr('verlauf.auswertung.dauer', { stunden: hours, minuten: rest })
}
