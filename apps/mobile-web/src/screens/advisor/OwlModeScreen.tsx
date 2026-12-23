import { useOptionalCopilotBridge } from './CopilotBridgeProvider'
import { GuestOwlGate } from './OwlGuestGate'
import { ConnectedOwlModeScreen } from './OwlModeScreen.connected'
import { OwlModeScreenView } from './OwlModeScreenView'
import type { OwlModeScreenProps } from './OwlModeScreen.types'

export function OwlModeScreen(props: OwlModeScreenProps) {
  const bridge = useOptionalCopilotBridge()
  const blockedAsGuest = props.isGuest === true || bridge?.isAuthenticated === false
  if (blockedAsGuest && props.initialCards === undefined) {
    return <GuestOwlGate {...props} />
  }
  if (props.initialCards !== undefined) {
    return <OwlModeScreenView key={props.taxYear} {...props} initialCards={props.initialCards} />
  }
  return <ConnectedOwlModeScreen {...props} />
}
