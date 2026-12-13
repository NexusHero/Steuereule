// The advisor ("Deine Eule") as one import: the legal sources, the chat and case types, the refund
// simulator, the input guard and the fallback dialogue router. Code inside packages/core imports
// the file it needs directly; this module keeps the public surface of `@steuereule/core` in one place.
export * from './advisor-sources'
export * from './advisor-types'
export {
  commuterAllowanceFrom,
  missingInputsHint,
  simulateAdvisorFieldDelta,
  simulatedDraftEffect,
  SIMULATION_INPUT_LABELS,
  workAllowancesOf,
  type AdvisorFieldSimulation,
  type SimulatedDraftEffect,
  type SimulationInput,
  type WorkAllowances,
} from './advisor-simulation'
export * from './advisor-guard'
export * from './advisor-evidence'
export * from './advisor-quality'
export * from './advisor-router'
