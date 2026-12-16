import type { Screen } from '@steuereule/core'

/**
 * A mask a root route opens in place of its own screen (H2-2, WEB-18): the printout and „Prüfen & bestätigen“
 * show it and come back to themselves. `navigation/routes/maskScreen.tsx` renders each one.
 *
 * `sonderausgaben` is the Sonderausgaben questions as a whole; `interview` opens the page of the interview that
 * holds the given question.
 */
export type Mask =
  | 'stammdaten'
  | 'commute'
  | 'chLohnausweis'
  | 'kind'
  | 'assessment'
  | 'lstb'
  | 'rente'
  | 'kapital'
  | 'vermietung'
  | 'sonderausgaben'
  | 'interview'
  | 'vorauszahlung'

/**
 * An interview field carries its own question. Keep the general page for references without a field.
 */
export function printoutMaskFor(screen: Screen, field?: string): Mask {
  switch (screen) {
    case 'lstb':
    case 'commute':
    case 'rente':
    case 'chLohnausweis':
    case 'kapital':
    case 'vermietung':
    case 'kind':
      return screen
    case 'interview':
      return field ? 'interview' : 'sonderausgaben'
    default:
      return 'stammdaten'
  }
}
