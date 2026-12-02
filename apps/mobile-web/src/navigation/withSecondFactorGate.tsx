import type { ComponentType } from 'react'
import { SecondFactorGate } from '../screens/security/SecondFactorGate'

/**
 * The screens of a signed-in account behind the second-factor gate (ADR-0117): an account that signs in with a
 * password and has no second factor sees its setup there instead of the screen. Anyone else gets the screen.
 */
export function withSecondFactorGate<Props extends object>(Screen: ComponentType<Props>): ComponentType<Props> {
  function Gated(props: Props) {
    return (
      <SecondFactorGate>
        <Screen {...props} />
      </SecondFactorGate>
    )
  }
  Gated.displayName = `SecondFactorGated(${Screen.displayName ?? Screen.name})`
  return Gated
}
