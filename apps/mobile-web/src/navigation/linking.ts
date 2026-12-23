import type { LinkingOptions, PathConfig } from '@react-navigation/native'
import type { AppTabParamList, CockpitStackParamList, HistoryStackParamList, ProfileStackParamList, RootStackParamList } from '../routing/routes'

const cockpitScreens: NonNullable<PathConfig<CockpitStackParamList>['screens']> = {
  CockpitHome: '',
  Interview: { path: 'steuerjahr/:year/interview', parse: { year: Number } },
  AccountWall: 'konto-wand',
  Lstb: { path: 'steuerjahr/:year/lstb', parse: { year: Number } },
  Pension: { path: 'steuerjahr/:year/rente', parse: { year: Number } },
  CrossBorder: { path: 'steuerjahr/:year/schweiz', parse: { year: Number } },
  Catalog: {
    path: 'steuerjahr/:year/katalog/:entry',
    parse: {
      year: Number,
      revisit: (v: string) => v === '1',
    },
    stringify: {
      revisit: (v: boolean) => (v ? '1' : ''),
    },
  },
  Workdays: { path: 'steuerjahr/:year/arbeitstage', parse: { year: Number } },
  Submission: { path: 'steuerjahr/:year/abgabe', parse: { year: Number } },
  Plausibility: { path: 'steuerjahr/:year/plausibilitaet', parse: { year: Number } },
  FilingTypeComparison: { path: 'steuerjahr/:year/veranlagungsvergleich', parse: { year: Number } },
  TaxClassComparison: { path: 'steuerjahr/:year/steuerklassen-rechner', parse: { year: Number } },
  Assessment: { path: 'steuerjahr/:year/bescheid', parse: { year: Number } },
  Prepayments: { path: 'steuerjahr/:year/vorauszahlungen', parse: { year: Number } },
  YearPreview: { path: 'steuerjahr/:year/vorschau', parse: { year: Number } },
  Capital: { path: 'steuerjahr/:year/kapital', parse: { year: Number } },
  Rental: { path: 'steuerjahr/:year/vermietung', parse: { year: Number } },
  Children: { path: 'steuerjahr/:year/kinder', parse: { year: Number } },
  CockpitMasterData: { path: 'steuerjahr/:year/stammdaten', parse: { year: Number } },
  OfficialForm: { path: 'steuerjahr/:year/formular/:form?', parse: { year: Number, page: Number, scale: Number } },
  Partner: { path: 'steuerjahr/:year/partner/:area', parse: { year: Number } },
  Strom: { path: 'steuerjahr/:year/strom/:step', parse: { year: Number } },
  Business: { path: 'steuerjahr/:year/selbststaendig/:page?', parse: { year: Number } },
  Printout: 'steuerjahr/:year/ausdruck',
  Confirmation: 'steuerjahr/:year/bestaetigung',
}

const profileScreens: NonNullable<PathConfig<ProfileStackParamList>['screens']> = {
  ProfileHome: '',
  Privacy: 'datenschutz',
  Security: 'sicherheit',
  ProfileMasterData: 'stammdaten',
}

const historyScreens: NonNullable<PathConfig<HistoryStackParamList>['screens']> = {
  HistoryHome: '',
  HistoryDevelopment: 'entwicklung',
  HistoryDocuments: 'unterlagen',
  HistoryYear: { path: ':year', parse: { year: Number } },
}

const appConfig: PathConfig<AppTabParamList> = {
  path: 'app',
  initialRouteName: 'Cockpit',
  screens: {
    Cockpit: {
      path: '',
      initialRouteName: 'CockpitHome',
      screens: cockpitScreens,
    } as PathConfig<CockpitStackParamList> as never,
    Owl: 'eule',
    Receipts: 'belege',
    // The year list moved into the Verlauf (ADR-0098 §1): old links to the list land there.
    History: {
      path: 'verlauf',
      alias: ['steuerjahre', 'jahre', 'erklaerungen'],
      initialRouteName: 'HistoryHome',
      screens: historyScreens,
    } as PathConfig<HistoryStackParamList> as never,
    Profile: {
      path: 'profil',
      initialRouteName: 'ProfileHome',
      screens: profileScreens,
    } as PathConfig<ProfileStackParamList> as never,
  },
}

const rootScreens: Record<keyof RootStackParamList, unknown> = {
  Splash: '',
  Login: 'login',
  Registration: 'registrierung',
  Onboarding: 'onboarding',
  App: appConfig,
  Device: 'device',
  Legal: 'rechtliches/:page',
  PasswordReset: 'passwort-zuruecksetzen',
  OauthConsent: 'oauth/consent',
  ReminderUnsubscribe: 'erinnerungen/abmelden',
}

export const linking: LinkingOptions<RootStackParamList> = {
  // The app's own scheme (app.json): a notification tap or a link from outside opens a route of the app (ADR-0122).
  prefixes: ['steuereule://'],
  config: {
    screens: rootScreens,
  } as NonNullable<LinkingOptions<RootStackParamList>['config']>,
}

/** The translation key of each route's browser tab title. */
const ROUTE_TITLE_KEYS: Readonly<Record<string, string>> = {
  Splash: 'dokumentTitel.Splash',
  Login: 'dokumentTitel.Login',
  Registration: 'dokumentTitel.Registration',
  Onboarding: 'dokumentTitel.Onboarding',
  CockpitHome: 'dokumentTitel.CockpitHome',
  Cockpit: 'dokumentTitel.Cockpit',
  Interview: 'dokumentTitel.Interview',
  Lstb: 'dokumentTitel.Lstb',
  Pension: 'dokumentTitel.Pension',
  CrossBorder: 'dokumentTitel.CrossBorder',
  Catalog: 'dokumentTitel.Catalog',
  Workdays: 'dokumentTitel.Workdays',
  Submission: 'dokumentTitel.Submission',
  Plausibility: 'dokumentTitel.Plausibility',
  FilingTypeComparison: 'dokumentTitel.FilingTypeComparison',
  TaxClassComparison: 'dokumentTitel.TaxClassComparison',
  Assessment: 'dokumentTitel.Assessment',
  Prepayments: 'dokumentTitel.Prepayments',
  YearPreview: 'dokumentTitel.YearPreview',
  Capital: 'dokumentTitel.Capital',
  Rental: 'dokumentTitel.Rental',
  Children: 'dokumentTitel.Children',
  CockpitMasterData: 'dokumentTitel.CockpitMasterData',
  OfficialForm: 'dokumentTitel.OfficialForm',
  Partner: 'dokumentTitel.Partner',
  Strom: 'dokumentTitel.Strom',
  Business: 'dokumentTitel.Business',
  Owl: 'dokumentTitel.Owl',
  Receipts: 'dokumentTitel.Receipts',
  History: 'dokumentTitel.History',
  HistoryHome: 'dokumentTitel.HistoryHome',
  HistoryYear: 'dokumentTitel.HistoryYear',
  HistoryDevelopment: 'dokumentTitel.HistoryDevelopment',
  HistoryDocuments: 'dokumentTitel.HistoryDocuments',
  ProfileHome: 'dokumentTitel.ProfileHome',
  Profile: 'dokumentTitel.Profile',
  Privacy: 'dokumentTitel.Privacy',
  Security: 'dokumentTitel.Security',
  ProfileMasterData: 'dokumentTitel.ProfileMasterData',
  Printout: 'dokumentTitel.Printout',
  Confirmation: 'dokumentTitel.Confirmation',
  Legal: 'dokumentTitel.Legal',
  Device: 'dokumentTitel.Device',
  PasswordReset: 'dokumentTitel.PasswordReset',
  ReminderUnsubscribe: 'dokumentTitel.ReminderUnsubscribe',
  OauthConsent: 'dokumentTitel.OauthConsent',
}

/** The browser tab title of a route in the app language; the brand alone for a route without its own title. */
export function formatDocumentTitle(routeName: string | undefined, tr: (key: string) => string): string {
  return tr((routeName && ROUTE_TITLE_KEYS[routeName]) || 'dokumentTitel.standard')
}
