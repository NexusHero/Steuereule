import type { Cents, Rappen } from '../common/cents'
import type { IsoDate } from '../domains/ledger/journal'

export interface BusinessReceiptRead {
  /** The total to pay in cents (gross). */
  readonly grossCents: Cents | null
  /** A CHF original can be shown, but never posted as the euro amount of the book. */
  readonly grossRappen?: Rappen
  /** The VAT rate the receipt states; 0 for an invoice without VAT (Kleinunternehmer, § 19 UStG). */
  readonly vatRate: 19 | 7 | 0 | null
  readonly date: IsoDate | null
  readonly invoiceNumber: string | null
  /** A short description for the booking text: the first item line or the issuer's line. */
  readonly description: string
}
