/**
 * Whether the device is online. The web build reports online: a browser tab shows its own failures per request.
 * The native app is strictly online (ADR-0122 rule 10) and blocks on no connection: `useConnectivity.native.ts`.
 */
export function useConnectivity(): boolean {
  return true
}
