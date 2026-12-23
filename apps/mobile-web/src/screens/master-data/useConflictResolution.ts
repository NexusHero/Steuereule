import { useReducer } from 'react'
import type { MasterDataDraft } from '../../household/masterDataMapping'
import type { Comparison } from './mergeDraft'

type Previous = {
  choice: Comparison
  base: MasterDataDraft
  version: string | undefined
  local: MasterDataDraft
}

type State =
  | { phase: 'editing' }
  | { phase: 'conflict' }
  | { phase: 'comparing'; comparison: Comparison; previous: Previous | null }
  | { phase: 'reviewing'; previous: Previous | null }

type Action =
  | { type: 'edit' | 'conflict' | 'reset' | 'undo' }
  | { type: 'compare'; next: Comparison; previous: Previous | null }

function transition(state: State, action: Action): State {
  switch (action.type) {
    case 'edit':
      return state.phase === 'comparing' || state.phase === 'conflict' ? { phase: 'conflict' } : { phase: 'editing' }
    case 'conflict':
      return { phase: 'conflict' }
    case 'reset':
      return { phase: 'editing' }
    case 'compare':
      return action.next.disputed.length
        ? { phase: 'comparing', comparison: action.next, previous: action.previous }
        : { phase: 'reviewing', previous: action.previous }
    case 'undo':
      return 'previous' in state && state.previous
        ? { phase: 'comparing', comparison: state.previous.choice, previous: null }
        : state
  }
}

export function useConflictResolution() {
  const [state, dispatch] = useReducer(transition, { phase: 'editing' })
  return {
    conflict: state.phase === 'conflict' || state.phase === 'comparing',
    comparison: state.phase === 'comparing' ? state.comparison : null,
    previous: 'previous' in state ? state.previous : null,
    reviewing: state.phase === 'reviewing',
    dispatch,
  }
}
