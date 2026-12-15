import { wageText } from '@steuereule/core'
import { Inject, Injectable, Optional } from '@nestjs/common'
import { InvalidInputError, NotFoundError } from '../common/domain-error.js'
import { TRANSACTION_RUNNER, type TransactionRunner } from '../common/transaction-runner.js'
import { WAGE_TAX_CERTIFICATE_FIELDS, PENSION_FIELDS, RENTAL_FIELDS, provenanceKey, type Provenance, type Screen } from '@steuereule/core'
import { ConfirmationService } from '../confirmation/confirmation.service.js'
import { CAPITAL_REPOSITORY, type CapitalRepository } from '../capital/capital.repository.js'
import { PROVENANCE_REPOSITORY, type ProvenanceRecord, type ProvenanceRepository } from '../marking/marking.repository.js'
import { WAGE_TAX_CERTIFICATE_REPOSITORY, type WageTaxCertificateRepository } from '../lstb/lstb.repository.js'
import { PENSION_REPOSITORY, type PensionRepository } from '../pension/pension.repository.js'
import { RENTAL_REPOSITORY, type RentalRepository } from '../rental/rental.repository.js'
import { alreadyTakenOver, TAX_YEAR_ROLLOVER_REPOSITORY, type TaxYearRolloverRepository } from './year-takeover.repository.js'
import type { RolloverResponseDto } from './dto/takeover-response.dto.js'
import { AuditService } from '../audit/audit.service.js'
import { appendReadAudit } from '../common/read-audit.js'

export const MAX_PAST_YEARS = 4

function fromTakeover(r: ProvenanceRecord): boolean {
  return r.provenance.kind === 'uebernahme' || r.proposal?.provenance.kind === 'uebernahme'
}

/** Application logic for the Jahresübernahme. */
@Injectable()
export class TakeoverService {
  constructor(
    @Inject(PROVENANCE_REPOSITORY) private readonly repository: ProvenanceRepository,
    @Inject(ConfirmationService) private readonly confirmation: ConfirmationService,
    @Inject(WAGE_TAX_CERTIFICATE_REPOSITORY) private readonly lstbRepository: WageTaxCertificateRepository,
    @Inject(PENSION_REPOSITORY) private readonly pensionRepository: PensionRepository,
    @Inject(CAPITAL_REPOSITORY) private readonly capitalRepository: CapitalRepository,
    @Inject(RENTAL_REPOSITORY) private readonly rentalRepository: RentalRepository,
    @Inject(TAX_YEAR_ROLLOVER_REPOSITORY) private readonly yearTakeoverRepository: TaxYearRolloverRepository,
    /** The whole takeover commits or rolls back as one: a failure halfway leaves no marking that blocks the retry. */
    @Inject(TRANSACTION_RUNNER) private readonly transactions: TransactionRunner,
    @Optional() @Inject(AuditService) private readonly audit?: AuditService,
  ) {}

  private async markings(userId: string, taxYear: number): Promise<RolloverResponseDto> {
    const records = await this.repository.listForUserAndYears(userId, [taxYear])
    return {
      markings: records.flatMap((r) =>
        r.provenance.kind === 'uebernahme' ? [{ itemKey: r.key, lastYear: r.provenance.lastYear, confirmed: r.confirmed }] : [],
      ),
    }
  }

  async getState(userId: string, taxYear: number): Promise<RolloverResponseDto> {
    const state = await this.markings(userId, taxYear)
    if (state.markings.length > 0) await appendReadAudit(this.audit, userId, 'uebernahme')
    return state
  }

  async takeOver(userId: string, taxYear: number, lastYear: number): Promise<RolloverResponseDto> {
    if (!Number.isInteger(lastYear) || lastYear < 1 || lastYear >= taxYear) {
      throw new InvalidInputError('VORJAHR_INVALID', 'von must be a whole year strictly before the target year.')
    }
    if (lastYear < taxYear - MAX_PAST_YEARS) {
      throw new InvalidInputError('VORJAHR_TOO_FAR_BACK', `von is more than ${MAX_PAST_YEARS} years back — at most 4 previous years are supported.`)
    }
    return this.transactions.run(async () => {
      const [recorded, existing] = await Promise.all([
        this.yearTakeoverRepository.findForUserAndYear(userId, taxYear),
        this.repository.listForUserAndYears(userId, [taxYear]),
      ])
      if (recorded !== null || existing.some(fromTakeover)) throw alreadyTakenOver()

      const [lstbSource, pensionSource, capitalSource, rentalSources] = await Promise.all([
        this.lstbRepository.findForUserAndYear(userId, lastYear),
        this.pensionRepository.findForUserAndYear(userId, lastYear),
        this.capitalRepository.findForUserAndYear(userId, lastYear),
        this.rentalRepository.listForUserAndYear(userId, lastYear),
      ])
      if (lstbSource === null && pensionSource === null && capitalSource === null && rentalSources.length === 0) {
        throw new NotFoundError('NOTHING_TO_TAKE_OVER', `Nothing to take over from ${lastYear} — no LStB, Rente, Kapital or Vermietung exists.`)
      }

      // The record of the year is written first: of two concurrent takeovers, the database's unique index
      // (userId, steuerjahr) lets one through and refuses the other before it has copied anything.
      await this.yearTakeoverRepository.record(userId, taxYear, lastYear)

      const provenance: Provenance = { kind: 'uebernahme', lastYear }
      const copy = async <F extends string>(screen: Screen, fields: readonly F[], source: Readonly<Record<F, string | null>>, instance?: string) => {
        for (const field of fields) {
          await this.confirmation.write(userId, taxYear, provenanceKey(screen, field, instance), source[field], provenance)
        }
      }
      if (lstbSource !== null) {
        for (const field of WAGE_TAX_CERTIFICATE_FIELDS) {
          await this.confirmation.write(userId, taxYear, provenanceKey('lstb', field), wageText(lstbSource[field]), provenance)
        }
      }
      if (pensionSource !== null) await copy('rente', ['rentenart' as const, ...PENSION_FIELDS], { ...pensionSource, jahresbetrag: wageText(pensionSource.jahresbetrag), rentenfreibetrag: wageText(pensionSource.rentenfreibetrag) })
      if (capitalSource !== null) await copy('kapital', ['kapitalertraege' as const], { kapitalertraege: wageText(capitalSource.kapitalertraege) })
      for (const property of rentalSources) {
        // The same object as last year's (ADR-0099 §8): its key and purchase date go along, the repairs stay in their year.
        const copied = await this.rentalRepository.create(userId, taxYear, { propertyKey: property.propertyKey ?? property.id, anschaffungsdatum: property.anschaffungsdatum ?? null })
        await copy('vermietung', RENTAL_FIELDS, {
          mieteinnahmen: wageText(property.mieteinnahmen),
          anschaffungskosten: wageText(property.anschaffungskosten),
          werbungskosten: wageText(property.werbungskosten),
          baujahr: property.baujahr,
        }, copied.id)
      }

      return this.markings(userId, taxYear)
    })
  }
}
