import { useEffect, useState } from 'react'
import * as Network from 'expo-network'

/**
 * Whether the device has a connection that reaches the internet (ADR-0122 rule 10). Optimistic until the first
 * answer, so a cold start does not flash the offline notice.
 */
export function useConnectivity(): boolean {
  const [online, setOnline] = useState(true)
  useEffect(() => {
    let active = true
    const apply = (state: Network.NetworkState) => {
      if (active) setOnline(state.isConnected !== false && state.isInternetReachable !== false)
    }
    void Network.getNetworkStateAsync().then(apply, () => undefined)
    const subscription = Network.addNetworkStateListener(apply)
    return () => {
      active = false
      subscription.remove()
    }
  }, [])
  return online
}
