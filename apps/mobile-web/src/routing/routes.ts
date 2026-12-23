import type { NavigatorScreenParams } from '@react-navigation/native'
import { PAYMENT_RETURN_PARAM, parsePaymentReturn, type PaymentReturn, type PaymentReturnParams } from '@steuereule/core'

export type LegalPage = 'impressum' | 'datenschutz' | 'agb' | 'hinweise'

export type CatalogEntryParam =
  | 'lebenslagen'
  | 'einkuenfte'
  | 'sonderausgaben'
  | 'alleinerziehend'
  | 'haushalt'
  | 'gesundheit'
  | 'vorauszahlungen'
  | 'steuerklassen'
export type PartnerAreaParam = 'lstb' | 'arbeitsweg' | 'schweiz' | 'rente'

export type CockpitStackParamList = {
  CockpitHome: undefined
  Interview: { year: number }
  AccountWall: { topic: 'kapital' | 'vermietung' } | undefined
  Lstb: { year: number }
  Pension: { year: number }
  CrossBorder: { year: number }
  Catalog: { year: number; entry: CatalogEntryParam; revisit?: boolean }
  Workdays: { year: number }
  Submission: { year: number }
  Plausibility: { year: number }
  FilingTypeComparison: { year: number }
  TaxClassComparison: { year: number }
  Assessment: { year: number }
  /** The notice on income tax prepayments and the proposal to adjust them (#652). */
  Prepayments: { year: number }
  YearPreview: { year: number }
  Capital: { year: number }
  Rental: { year: number }
  Children: { year: number }
  CockpitMasterData: { year: number }
  /** The official Vordrucke on their own screen; `form` opens one first, e.g. `anlage-n`. */
  OfficialForm: { year: number; form?: string; page?: number; scale?: number }
  Partner: { year: number; area: PartnerAreaParam }
  /** The Strom (ADR-0089): one address segment per step, e.g. `spenden` or `auswahl`. */
  Strom: { year: number; step: string; from?: 'formular' }
  /** The self-employed area (ADR-0101): `page` is one address segment (`buch`, `bank`, `elster` ...), none is the overview. */
  /** Reached by the Stripe return trip of the self-employment tier: carries the shared return parameter (WEB-1). */
  Business: { year: number; page?: string; person?: 'A' | 'B'; betrieb?: string } & PaymentReturnParams
  // Inside the app shell, so the navigation stays from Abgabe to Ausdruck (#682). Reached by the Stripe return
  // trip: the parameter is the one the API writes (shared contract, WEB-1).
  Printout: { year: string } & PaymentReturnParams
  Confirmation: { year: string }
}

export const SHEET_ROUTE_NAMES: readonly (keyof CockpitStackParamList)[] = [
  'Lstb',
  'CrossBorder',
  'Pension',
  'Catalog',
  'Workdays',
  'Capital',
  'Rental',
  'Children',
  'Partner',
]

export function isSheetRouteName(name: string | undefined): boolean {
  return name !== undefined && (SHEET_ROUTE_NAMES as readonly string[]).includes(name)
}

export type ProfileStackParamList = {
  ProfileHome: undefined
  Privacy: undefined
  Security: undefined
  ProfileMasterData: undefined
}

/** The Verlauf (ADR-0098): the timeline, one year's page, and the development over the years. */
export type HistoryStackParamList = {
  HistoryHome: undefined
  HistoryYear: { year: number }
  HistoryDevelopment: undefined
  /** The Bescheide, the time to them and the Einsprüche (ADR-0099 §9). */
  HistoryDocuments: undefined
}

export type AppTabParamList = {
  Cockpit: NavigatorScreenParams<CockpitStackParamList> | undefined
  Owl: undefined
  Receipts: { unassigned?: boolean; upload?: boolean } | undefined
  /** The Verlauf over all years (ADR-0098); it took over the year list. */
  History: NavigatorScreenParams<HistoryStackParamList> | undefined
  Profile: NavigatorScreenParams<ProfileStackParamList> | undefined
}

export type RootStackParamList = {
  Splash: undefined
  /** `bestaetigt`/`error` arrive from the e-mail verification link (WEB-5); `sozial`+`error` from a failed provider sign-in (WEB-33). */
  Login: { forgot?: boolean; expired?: boolean; bestaetigt?: string; error?: string; sozial?: string } | undefined
  Registration: undefined
  Onboarding: undefined
  App: { start?: 'interview' } | (NavigatorScreenParams<AppTabParamList> & { start?: 'interview' }) | undefined
  Device: { user_code?: string } | undefined
  Legal: { page: LegalPage }
  PasswordReset: { token?: string | undefined; error?: string | undefined } | undefined
  OauthConsent: { client_id?: string; scope?: string } | undefined
  /** ADR-0118 §7: the unsubscribe link of a reminder e-mail. */
  ReminderUnsubscribe: { token?: string | undefined } | undefined
}

/** The outcome of the payment return trip a route was reached with, read by the shared contract (WEB-1). */
export function paymentReturnOf(params: PaymentReturnParams | undefined): PaymentReturn | undefined {
  return parsePaymentReturn(params?.[PAYMENT_RETURN_PARAM])
}
