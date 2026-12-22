import type { TaxCasePart, TaxCaseReader, TaxCaseRecords } from '../tax-case/tax-case.reader.js'

/** The parts of a tax case the previous year may stand in for. The Kopplung is not one: Person B agrees per year. */
export const STAND_IN_PARTS = ['wageTaxCertificate', 'salaryStatement', 'commute', 'pension', 'capital', 'rentals', 'children', 'interviewRows'] as const satisfies readonly TaxCasePart[]
export type StandInPart = (typeof STAND_IN_PARTS)[number]

const isStandInPart = (part: TaxCasePart): part is StandInPart => (STAND_IN_PARTS as readonly TaxCasePart[]).includes(part)
const isEmpty = (value: unknown): boolean => value === null || (Array.isArray(value) && value.length === 0)

/**
 * Reads one person's running year with the previous year standing in where the running year is empty
 * (ADR-0129). A record of the running year always wins; a part without one reads as the previous year's.
 * The interview is merged answer by answer, since a year is answered step by step: an answer of the running
 * year wins, an unanswered question reads as last year's answer. Nothing is written, and `used` names every
 * part that took something from the previous year.
 *
 * Only the owner's running year is touched: another year, and another person (the spouse of a joint
 * return), read exactly as stored.
 */
export class StandInTaxCaseReader implements TaxCaseReader {
  private readonly standIns = new Set<StandInPart>()
  private readonly previous = new Map<StandInPart, Promise<unknown>>()

  constructor(
    private readonly inner: TaxCaseReader,
    private readonly ownerId: string,
    private readonly taxYear: number,
  ) {}

  /** The parts that took a value from the previous year, in the order of `STAND_IN_PARTS`. */
  get used(): StandInPart[] {
    return STAND_IN_PARTS.filter((part) => this.standIns.has(part))
  }

  async read<P extends TaxCasePart>(userId: string, taxYear: number, parts: readonly P[]): Promise<Pick<TaxCaseRecords, P>> {
    const own = await this.inner.read(userId, taxYear, parts)
    if (userId !== this.ownerId || taxYear !== this.taxYear) return own
    const records: Partial<Record<TaxCasePart, unknown>> = { ...own }
    for (const part of parts) {
      if (!isStandInPart(part)) continue
      const ownValue = (own as Partial<Record<TaxCasePart, unknown>>)[part]
      if (part === 'interviewRows') {
        records[part] = this.mergedInterview(ownValue as TaxCaseRecords['interviewRows'], (await this.previousOf(part)) as TaxCaseRecords['interviewRows'])
      } else if (isEmpty(ownValue)) {
        const previous = await this.previousOf(part)
        if (!isEmpty(previous)) {
          records[part] = previous
          this.standIns.add(part)
        }
      }
    }
    return records as Pick<TaxCaseRecords, P>
  }

  private previousOf(part: StandInPart): Promise<unknown> {
    let pending = this.previous.get(part)
    if (pending === undefined) {
      pending = this.inner.read(this.ownerId, this.taxYear - 1, [part]).then((records) => (records as Partial<Record<TaxCasePart, unknown>>)[part])
      this.previous.set(part, pending)
    }
    return pending
  }

  private mergedInterview(own: TaxCaseRecords['interviewRows'], previous: TaxCaseRecords['interviewRows']): TaxCaseRecords['interviewRows'] {
    const answered = new Set(own.map((row) => row.questionId))
    // A payment is a fact of its own year. Even the prior "yes" would falsely imply a payment this year.
    const carried = previous.filter((row) => !row.questionId.startsWith('vorauszahlungen-') && !answered.has(row.questionId))
    if (carried.length > 0) this.standIns.add('interviewRows')
    // The carried answers come first: `answersFrom` lets the last row of a key win.
    return [...carried, ...own]
  }
}
