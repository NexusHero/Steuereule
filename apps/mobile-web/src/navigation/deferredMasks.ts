import type { EmbeddedMasks } from '../routing/EmbeddedMask'
import { deferredScreen } from './deferredScreen'

// Both the cockpit and the advisor can open these masks. Share one cache key per screen.
export const AssessmentScreen = deferredScreen('AssessmentScreen', async () => (await import('../screens/assessment/AssessmentScreen')).AssessmentScreen)
export const RentalScreen = deferredScreen('RentalScreen', async () => (await import('../screens/rental/RentalScreen')).RentalScreen)
export const PrepaymentScreen = deferredScreen('PrepaymentScreen', async () => (await import('../screens/prepayment/PrepaymentScreen')).PrepaymentScreen)
export const CapitalScreen = deferredScreen('CapitalScreen', async () => (await import('../screens/capital/CapitalScreen')).CapitalScreen)

export const embeddedMasks: EmbeddedMasks = {
  assessment: AssessmentScreen,
  kapital: CapitalScreen,
  vermietung: RentalScreen,
}
