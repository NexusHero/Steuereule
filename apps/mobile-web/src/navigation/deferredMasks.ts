import { deferredScreen } from './deferredScreen'

// Both the cockpit and the advisor can open these masks. Share one cache key per screen.
export const AssessmentScreen = deferredScreen('AssessmentScreen', async () => (await import('../screens/assessment/AssessmentScreen')).AssessmentScreen)
export const RentalScreen = deferredScreen('RentalScreen', async () => (await import('../screens/rental/RentalScreen')).RentalScreen)
