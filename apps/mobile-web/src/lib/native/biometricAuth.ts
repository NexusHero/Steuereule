/** What the device offers for unlocking (ADR-0122 rule 5). The web build has none: no lock, no offer. */
export interface BiometricAuth {
  /** Biometrics (Face ID, fingerprint) are present and enrolled. */
  readonly isAvailable: () => Promise<boolean>
  /** Asks for the biometrics; the device PIN is the fallback. True when the user passed. */
  readonly authenticate: (promptMessage: string) => Promise<boolean>
}

export const biometricAuth: BiometricAuth = {
  isAvailable: async () => false,
  authenticate: async () => false,
}
