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
 * The mask the printout opens for a value of its preview. The printout sends every interview value to the
 * Sonderausgaben questions, and a value of a mask it has no screen for to the master data.
 */
export function printoutMaskFor(screen: Screen): Mask {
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
      return 'sonderausgaben'
    default:
      return 'stammdaten'
  }
}
