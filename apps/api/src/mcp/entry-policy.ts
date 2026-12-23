import type { Screen } from '@steuereule/core'

/** Fields only the user enters, even through their own assistant. */
export const isUserOnly = (screen: Screen, field: string): boolean => screen === 'stammdaten' && field.trim() === 'religion'
export const USER_ONLY_REFUSAL = 'USER_ONLY: Die Konfession trägt der Nutzer selbst in der App ein. Trage stattdessen stammdaten.kirchensteuerpflichtig („true“ oder „false“) ein.'
