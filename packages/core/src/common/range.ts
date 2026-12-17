/** A closed interval of amounts: the low and the high end of an estimate. */
export interface Range<Amount extends number = number> {
  readonly from: Amount
  readonly to: Amount
}
