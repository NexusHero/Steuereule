import type { LiveForm } from './live-values.js'

/**
 * The filled return of one tax year: every copy of every Vordruck with the values that stand in it, by the
 * field ids of that year's forms. The one intermediate state both ways of filing read (ADR-0127): the paper
 * printout draws these values onto the official forms, the electronic transmission maps the same field ids
 * onto the ELSTER data set. Neither way computes a value of its own.
 */
export interface FilledReturn {
  readonly taxYear: number
  /** The filled Vordrucke in print order; a form without a value is left out. */
  readonly forms: readonly LiveForm[]
  /** The persons the return is for, Person A first. */
  readonly persons: readonly string[]
}

/** The filled return with what still holds it back, whichever way it is filed. */
export interface FilledReturnState {
  readonly filled: FilledReturn
  /** What stops the return; empty = complete. Nothing paper-specific: a value too long for its box is the printout's concern. */
  readonly missing: readonly string[]
  /** Missing, but not stopping this return (the IBAN while the estimate is a payment throughout). */
  readonly hints: readonly string[]
}
