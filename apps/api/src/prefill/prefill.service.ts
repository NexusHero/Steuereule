import { markedUnit } from '../marking/marking-value.js'
import { Inject, Injectable, Logger } from '@nestjs/common'
import { exactCentsFromText, majorText, type Cents, backgroundRetrievalDue, expectedLetterOn, prefillPlan, prefillYears, reportDeviations, todayIso, type PrefillPlan, type ReportDeviation, type TaxOfficeReport } from '@steuereule/core'
import { AuditService } from '../audit/audit.service.js'
import { runAsDatabaseUser, withSystemDatabaseAccess } from '../common/database-identity.js'
import { ConflictError, InvalidInputError, NotFoundError, UnprocessableError } from '../common/domain-error.js'
import { ConfirmationService } from '../confirmation/confirmation.service.js'
import { PROFILE_REPOSITORY, type ProfileRepository } from '../profile/profile.repository.js'
import { PREFILL_SOURCE, type PrefillSource, type RevocationResult } from './prefill-source.js'
import { PREFILL_REPOSITORY, type PrefillAuthorizationRecord, type PrefillRepository } from './prefill.repository.js'

export type PrefillStatus = 'keiner' | 'beantragt' | 'aktiv'

export interface PrefillState {
  readonly available: boolean
  readonly status: PrefillStatus
  readonly requestedOn: string | null
  /** The day the letter with the code should have arrived (ADR-0121 rule 11). */
  readonly letterExpectedOn: string | null
  readonly lastRetrievedAt: Date | null
}

export interface RetrievalSummary {
  /** Reports new or corrected since the last retrieval. */
  readonly changedReports: number
  /** Fields filled, unconfirmed, with the origin finanzamt. */
  readonly filled: number
  /** Fields that kept their value and got the report as a proposal beside it. */
  readonly proposed: number
  /** The tax years of the new or corrected reports, newest first. */
  readonly changedYears: readonly number[]
}

/** One account whose background retrieval found new or corrected reports: the notice goes to it (ADR-0121 rule 11). */
export interface ChangedRetrieval {
  readonly userId: string
  readonly changedYears: readonly number[]
}

export interface BackgroundRetrievalResult {
  /** Accounts retrieved in this run. */
  readonly retrieved: number
  /** Retrievals that failed; they are due again in the next run. */
  readonly failed: number
  readonly changed: readonly ChangedRetrieval[]
}

/** The most accounts one run retrieves: the hourly run picks up the rest, so the tax office is asked in small steps. */
export const BACKGROUND_RETRIEVALS_PER_RUN = 50
const PAGE_SIZE = 200

export interface YearReports {
  readonly reports: readonly TaxOfficeReport[]
  readonly plan: PrefillPlan
  readonly deviations: readonly ReportDeviation[]
}

const NOTHING: RetrievalSummary = { changedReports: 0, filled: 0, proposed: 0, changedYears: [] }

/**
 * The Belegabruf (ADR-0121): the request for the authorisation, the code, the retrieval and its comparison with the
 * masks. Retrieved values go through the confirmation path as the origin `finanzamt`, so the rule that the user
 * wins (ADR-0111) holds for them as for every other source.
 */
@Injectable()
export class PrefillService {
  private readonly logger = new Logger(PrefillService.name)

  constructor(
    @Inject(PREFILL_REPOSITORY) private readonly repository: PrefillRepository,
    @Inject(PREFILL_SOURCE) private readonly source: PrefillSource,
    @Inject(PROFILE_REPOSITORY) private readonly profiles: Pick<ProfileRepository, 'findByUserId'>,
    @Inject(ConfirmationService) private readonly confirmation: Pick<ConfirmationService, 'write' | 'readRawValues' | 'list'>,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  get available(): boolean {
    return this.source.available
  }

  async state(userId: string): Promise<PrefillState> {
    if (!this.source.available) return { available: false, status: 'keiner', requestedOn: null, letterExpectedOn: null, lastRetrievedAt: null }
    const record = await this.repository.findAuthorization(userId)
    return stateOf(record)
  }

  async request(userId: string, today: string = todayIso()): Promise<PrefillState> {
    this.ensureAvailable()
    const current = await this.repository.findAuthorization(userId)
    if (current?.status === 'aktiv') throw new ConflictError('PREFILL_ALREADY_ACTIVE', 'Der Abruf ist schon eingerichtet.')
    await this.source.request(await this.taxIdOf(userId))
    const record: PrefillAuthorizationRecord = { status: 'beantragt', requestedOn: today, code: null, activatedAt: null, lastRetrievedAt: null }
    await this.repository.saveAuthorization(userId, record)
    await this.audit.append({ userId, action: 'WRITE', resource: 'belegabruf_antrag' })
    return stateOf(record)
  }

  /** The code from the letter, or one the user already has (ADR-0121 rule 5); a first retrieval follows at once. */
  async enterCode(userId: string, code: string, now: Date = new Date()): Promise<{ state: PrefillState; retrieval: RetrievalSummary }> {
    this.ensureAvailable()
    const taxId = await this.taxIdOf(userId)
    const normalized = code.trim().toUpperCase()
    if (!(await this.source.activate(taxId, normalized))) throw new InvalidInputError('PREFILL_CODE_REFUSED', 'Das Finanzamt hat den Abrufcode nicht angenommen.')
    const current = await this.repository.findAuthorization(userId)
    const record: PrefillAuthorizationRecord = { status: 'aktiv', requestedOn: current?.requestedOn ?? null, code: normalized, activatedAt: now, lastRetrievedAt: null }
    await this.repository.saveAuthorization(userId, record)
    await this.audit.append({ userId, action: 'WRITE', resource: 'belegabruf_code' })
    const retrieval = await this.retrieve(userId, now)
    return { state: stateOf((await this.repository.findAuthorization(userId)) ?? record), retrieval }
  }

  /**
   * Retrieves the reports of every open year and compares the new or corrected ones with the masks. A report
   * already compared is not written again, so a proposal the user dismissed does not come back.
   */
  async retrieve(userId: string, now: Date = new Date()): Promise<RetrievalSummary> {
    const record = await this.repository.findAuthorization(userId)
    if (!this.source.available || record?.status !== 'aktiv' || record.code === null) return NOTHING
    const taxId = await this.taxIdOf(userId)
    const years = prefillYears(todayIso(now), await this.repository.closedYears(userId))
    const reports = await this.source.retrieve(taxId, record.code, years)
    const changed = new Set(await this.repository.storeReports(userId, reports, now))
    const changedYears = [...new Set(reports.filter((r) => changed.has(r.id)).map((r) => r.taxYear))].sort((a, b) => b - a)
    let filled = 0
    let proposed = 0
    for (const year of years) {
      const plan = prefillPlan(await this.repository.listReports(userId, year), year)
      for (const value of plan.values) {
        if (!changed.has(value.reportId)) continue
        const result = await this.writeIfPossible(userId, year, value.key, value.value, value.reportId)
        if (result === 'geschrieben') filled += 1
        if (result === 'vorschlag') proposed += 1
      }
    }
    await this.repository.saveAuthorization(userId, { ...record, lastRetrievedAt: now })
    await this.audit.append({ userId, action: 'WRITE', resource: 'belegabruf_abruf' })
    return { changedReports: changed.size, filled, proposed, changedYears }
  }

  /**
   * The background retrieval (ADR-0121 rule 8), a step of the scheduled run: every account whose retrieval is set
   * up and due, at most `limit`. Which accounts are due is read on the system path, which sees no code and no
   * report; each retrieval then runs as its own account, as if the person had asked for it. A failed retrieval
   * keeps its last date, so it is due again in the next run.
   */
  async retrieveDue(now: Date = new Date(), limit: number = BACKGROUND_RETRIEVALS_PER_RUN): Promise<BackgroundRetrievalResult> {
    if (!this.source.available) return { retrieved: 0, failed: 0, changed: [] }
    const today = todayIso(now)
    const due: string[] = []
    let after: string | null = null
    await withSystemDatabaseAccess('prefill-sweep', async () => {
      while (due.length < limit) {
        const page = await this.repository.listActiveAuthorizations(after, PAGE_SIZE)
        for (const entry of page) if (due.length < limit && backgroundRetrievalDue(today, now, entry.lastRetrievedAt)) due.push(entry.userId)
        if (page.length < PAGE_SIZE) break
        after = page.at(-1)!.userId
      }
    })
    let retrieved = 0
    let failed = 0
    const changed: ChangedRetrieval[] = []
    for (const userId of due) {
      try {
        const summary = await runAsDatabaseUser(userId, () => this.retrieve(userId, now))
        retrieved += 1
        if (summary.changedReports > 0) changed.push({ userId, changedYears: summary.changedYears })
      } catch (error) {
        failed += 1
        // The account is not named: the log says only that one retrieval of the run failed, and why.
        this.logger.warn(`Background retrieval failed: ${error instanceof Error ? error.name : 'unknown'}`)
      }
    }
    return { retrieved, failed, changed }
  }

  async yearReports(userId: string, taxYear: number): Promise<YearReports> {
    this.ensureAvailable()
    const reports = await this.repository.listReports(userId, taxYear)
    const plan = prefillPlan(reports, taxYear)
    const values = await this.confirmation.readRawValues(userId, taxYear, plan.values.map((v) => v.key))
    const markings = new Map((await this.confirmation.list(userId, taxYear)).map((m) => [m.key, m]))
    // A value without a marking was typed by the user and counts as theirs, like a confirmed one (ADR-0052 §7).
    const current = new Map(Object.entries(values).map(([key, value]) => [key, { value: reportedFieldValue(key, value), confirmed: markings.get(key)?.confirmed ?? true }]))
    await this.audit.append({ userId, action: 'READ', resource: 'belegabruf_meldungen' })
    return { reports, plan, deviations: reportDeviations(plan, current) }
  }

  /** Ending the retrieval (ADR-0121 rule 12): everything stored goes; the authorisation is withdrawn where possible. */
  async end(userId: string): Promise<{ revocation: RevocationResult | null }> {
    this.ensureAvailable()
    const record = await this.repository.findAuthorization(userId)
    let revocation: RevocationResult | null = null
    if (record?.status === 'aktiv' && record.code !== null) {
      const profile = await this.profiles.findByUserId(userId)
      if (profile?.steuerId) revocation = await this.source.revoke(profile.steuerId, record.code)
    }
    await this.repository.deleteAll(userId)
    await this.audit.append({ userId, action: 'WRITE', resource: 'belegabruf_ende' })
    return { revocation }
  }

  private async writeIfPossible(userId: string, taxYear: number, key: string, value: Cents | string, reportId: string) {
    try {
      return await this.confirmation.write(userId, taxYear, key, typeof value === 'number' ? majorText(value) : value, { kind: 'finanzamt', reportId })
    } catch (error) {
      // A field the mask does not hold in this year (no record to write into) stays with its report.
      if (error instanceof NotFoundError) return 'unveraendert'
      throw error
    }
  }

  private ensureAvailable(): void {
    if (!this.source.available) throw new NotFoundError('PREFILL_UNAVAILABLE', 'Der Abruf vom Finanzamt ist nicht eingerichtet.')
  }

  private async taxIdOf(userId: string): Promise<string> {
    const taxId = (await this.profiles.findByUserId(userId))?.steuerId
    if (!taxId) throw new UnprocessableError('TAX_ID_MISSING', 'Für den Abruf braucht es deine Steuer-ID im Profil.')
    return taxId
  }
}

function stateOf(record: PrefillAuthorizationRecord | null): PrefillState {
  if (record === null) return { available: true, status: 'keiner', requestedOn: null, letterExpectedOn: null, lastRetrievedAt: null }
  return {
    available: true,
    status: record.status,
    requestedOn: record.requestedOn,
    letterExpectedOn: record.status === 'beantragt' && record.requestedOn !== null ? expectedLetterOn(record.requestedOn) : null,
    lastRetrievedAt: record.lastRetrievedAt,
  }
}

function reportedFieldValue(key: string, value: string | null) {
  if (value === null || value === 'spaeter' || value === 'unklar') return value
  const unit = markedUnit(key)
  if (unit === 'rappen') throw new RangeError('Unexpected currency in German tax report')
  return unit === 'cent' ? exactCentsFromText(value) : value
}
