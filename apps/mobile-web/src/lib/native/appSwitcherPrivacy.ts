/**
 * Keeps the tax data out of the operating system's app switcher (ADR-0122 rule 5). A browser has no app switcher
 * snapshot of its own to guard: nothing to do here. The native counterpart is `appSwitcherPrivacy.native.ts`.
 */
export function guardAppSwitcherSnapshot(): Promise<void> {
  return Promise.resolve()
}
