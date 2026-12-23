import { createContext, useContext } from 'react'
import type { CopilotBridgeContextValue } from './CopilotBridge.types'

export const CopilotBridgeContext = createContext<CopilotBridgeContextValue | null>(null)

export function useOptionalCopilotBridge(): CopilotBridgeContextValue | null {
  return useContext(CopilotBridgeContext)
}

export function useCopilotBridge(): CopilotBridgeContextValue {
  const ctx = useContext(CopilotBridgeContext)
  if (ctx === null) {
    throw new Error('useCopilotBridge() called outside a <CopilotBridgeProvider>.')
  }
  return ctx
}
