/** A fraction as a percentage with two decimals (0,18274 → 18,27); the float noise of the multiplication is rounded away. */
export const toPercent = (fraction: number): number => Math.round(fraction * 10_000) / 100

/** A fraction in hundredths of a percent, a whole number: sums and differences of these are exact. */
export const toBasisPoints = (fraction: number): number => Math.round(fraction * 10_000)

/** Hundredths of a percent back to a percentage (1827 → 18,27). */
export const fromBasisPoints = (basisPoints: number): number => basisPoints / 100
