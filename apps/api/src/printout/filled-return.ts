import type { LiveForm } from './live-values.js'

/**
 * The filled return of one tax year: every copy of every Vordruck with the values that stand in it, by the
 * field ids of that year's forms. The one intermediate state both ways of filing read (ADR-0127): the paper
 * printout draws these values onto the official forms, the electronic transmission maps the same field ids
 * onto the ELSTER data set. Neither way computes a value of its own. The values are the ones the forms show;
 * `kinds` says how each is to be read.
 */
/** What a field of a Vordruck holds, as the year's measured forms name it (`art`). */
export const FIELD_KINDS = ['kreuz', 'text', 'euro', 'euroCent'] as const
export type FieldKind = (typeof FIELD_KINDS)[number]

export const isFieldKind = (art: string): art is FieldKind => (FIELD_KINDS as readonly string[]).includes(art)

/**
 * The amount a field holds, in cents, read from the one form each kind is written in: whole euros as digits
 * (`euro`), euros and two decimals after a comma (`euroCent`). Null for a field that is no amount, and for a
 * value that is not in that form: a way of filing that needs the number refuses such a value, it does not guess.
 * A `text` field stays text: dates and rates in it are as printed.
 */
export function amountInCents(kind: FieldKind, value: string | true): number | null {
  if (value === true) return null
  if (kind === 'euro') return /^-?\d+$/.test(value) ? Number(value) * 100 : null
  if (kind === 'euroCent') {
    const match = /^(-?)(\d+),(\d{2})$/.exec(value)
    return match ? (match[1] ? -1 : 1) * (Number(match[2]) * 100 + Number(match[3])) : null
  }
  return null
}

export interface FilledReturn {
  readonly taxYear: number
  /** The filled Vordrucke in print order; a form without a value is left out. */
  readonly forms: readonly LiveForm[]
  /** The kind of every field id that holds a value in `forms`, so a reader takes an amount as a number and not as print. */
  readonly kinds: Readonly<Record<string, FieldKind>>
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
