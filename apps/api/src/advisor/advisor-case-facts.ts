import { answersFrom } from '../interview/answers.js'
import { asCents, euroFromCents, type Cents } from '@steuereule/core'
import { statementFrancs } from '../ch-salary-certificate/salary-certificate-data.js'
import { wageText } from '@steuereule/core'
import {
  PROFESSION_VALUES, JOB_VALUES, FOREIGN_VALUES, GERMAN_JOB_VALUES, PARTNER_JOB_VALUES, PARTNER_FOREIGN_VALUES, INCOME_VALUES, YES_NO_VALUES,
  isDailyBenefitSource,
  amountFromAnswer,
  childcareDeductionCents,
  homeOfficeDaysFromInterview,
  buildRecordHandles,
  type AdvisorRecordHandles,
  type CaseDigest,
  type Profession,
  ageAtEndOfYear,
  calculateWorkdays,
  commuteIncomplete,
  filingDeadlineFor,
  isSupportedIncomeTaxYear,
  voluntaryFilingDeadlineFor,
  type CaseFurtherFacts,
  effectivePublicHolidays,
  commuteCalendarByWay,
  hasSecondWay,
  type PersonBFigures,
  YES_NO_GATE_IDS,
} from '@steuereule/core'
import { HISTORY_ANALYSIS_READER, tryFilingState, type HistoryAnalysisReader } from './history-analysis.port.js'
import { Inject, Injectable, Optional } from '@nestjs/common'
import { checkPiiFree } from '../ki/ki.adapter.js'
import { CAPITAL_REPOSITORY, type CapitalRepository } from '../capital/capital.repository.js'
import { CROSS_BORDER_SALARY_STATEMENT_REPOSITORY, type CrossBorderSalaryStatementRepository } from '../ch-salary-certificate/ch-salary-certificate.repository.js'
import { CHILD_REPOSITORY, type ChildRepository } from '../children/child.repository.js'
import { workExpensePartsCents } from '../tax-estimate/estimate-work-expenses.js'
import { COMMUTE_REPOSITORY, type CommuteInputs, type CommuteRepository } from '../commute/commute.repository.js'
import { ConfirmationService } from '../confirmation/confirmation.service.js'
import { INTERVIEW_ANSWER_REPOSITORY, type InterviewAnswerRepository } from '../interview/interview-answer.repository.js'
import { WAGE_TAX_CERTIFICATE_REPOSITORY, type WageTaxCertificateRepository } from '../lstb/lstb.repository.js'
import { OwlModeService } from '../owl-mode/owl-mode.service.js'
import { PROFILE_REPOSITORY, type ProfileRepository } from '../profile/profile.repository.js'
import { PENSION_REPOSITORY, type PensionRecord, type PensionRepository } from '../pension/pension.repository.js'
import { RENTAL_REPOSITORY, type RentalRepository } from '../rental/rental.repository.js'
import { parseNum } from './advisor-shared.js'

/** What the owl is told about the case: the figures of the return without anything personal, and the neutral names of its records. */
@Injectable()
export class AdvisorCaseFacts {
  constructor(
    @Inject(CAPITAL_REPOSITORY) private readonly capitalRepo: CapitalRepository,
    @Inject(CROSS_BORDER_SALARY_STATEMENT_REPOSITORY) private readonly chRepo: CrossBorderSalaryStatementRepository,
    @Inject(CHILD_REPOSITORY) private readonly childRepo: ChildRepository,
    @Inject(COMMUTE_REPOSITORY) private readonly commuteRepo: CommuteRepository,
    @Inject(ConfirmationService) private readonly confirmationService: ConfirmationService,
    @Inject(INTERVIEW_ANSWER_REPOSITORY) private readonly interviewRepo: InterviewAnswerRepository,
    @Inject(WAGE_TAX_CERTIFICATE_REPOSITORY) private readonly lstbRepo: WageTaxCertificateRepository,
    @Inject(OwlModeService) private readonly owlModeService: OwlModeService,
    @Inject(PROFILE_REPOSITORY) private readonly profileRepo: ProfileRepository,
    @Inject(RENTAL_REPOSITORY) private readonly rentalRepo: RentalRepository,
    @Inject(PENSION_REPOSITORY) private readonly pensionRepo: PensionRepository,
    @Optional() @Inject(HISTORY_ANALYSIS_READER) private readonly history?: HistoryAnalysisReader,
  ) {}

  /** Names of the user and their children, so free text can be scrubbed before it reaches any model. */
  async knownNamesForScrubbing(userId: string, taxYear: number): Promise<string[]> {
    const names: string[] = []
    const profile = await this.profileRepo.findByUserId(userId)
    if (profile?.firstName) names.push(profile.firstName)
    if (profile?.lastName) names.push(profile.lastName)
    const children = await this.childRepo.listForUserAndYear(userId, taxYear)
    for (const child of children) {
      if (child.firstName) names.push(child.firstName)
      if (child.lastName) names.push(child.lastName)
    }
    return names
  }

  /**
   * The stored rental objects and children under the neutral names the owl uses for them. Only the
   * names go to the model; the ids stay here and are filled into a draft when it is staged.
   */
  async loadRecordHandles(userId: string, taxYear: number): Promise<AdvisorRecordHandles> {
    const [children, rentals] = await Promise.all([
      this.childRepo.listForUserAndYear(userId, taxYear),
      this.rentalRepo.listForUserAndYear(userId, taxYear),
    ])
    return {
      vermietung: buildRecordHandles('vermietung', rentals.map((rental) => rental.id)),
      kind: buildRecordHandles('kind', children.map((child) => child.id)),
    }
  }

  /** Person B's figures already entered (ADR-0073): amounts and kilometres only, nothing that names her or him. */
  async personBFigures(spouseUserId: string, taxYear: number): Promise<PersonBFigures> {
    const [lstb, ch, commute, pension] = await Promise.all([
      this.lstbRepo.findForUserAndYear(spouseUserId, taxYear),
      this.chRepo.findForUserAndYear(spouseUserId, taxYear),
      this.commuteRepo.findForUserAndYear(spouseUserId, taxYear),
      this.pensionRepo.findForUserAndYear(spouseUserId, taxYear),
    ])
    const figures: PersonBFigures = {
      grossWageEur: parseNum(wageText(lstb?.bruttoarbeitslohn)),
      grossWageChf: statementFrancs(ch?.fields['bruttolohn-total']),
      ...(isDailyBenefitSource(ch?.nGre?.taggeldQuelle) ? { dailyBenefitSource: ch.nGre.taggeldQuelle } : {}),
      commuteKm: commute?.oneWayKm ?? null,
      ...(commute && hasSecondWay(commute) ? { twoWays: true } : {}),
      pensionAnnualEur: typeof pension?.jahresbetrag === 'number' ? euroFromCents(pension.jahresbetrag) : null,
    }
    checkPiiFree(figures)
    return figures
  }

  async buildCaseDigest(userId: string, taxYear: number): Promise<CaseDigest> {
    const [
      currentYearAnswers,
      lastYearAnswers,
      lstbRecord,
      chRecord,
      commuteRecord,
      children,
      rentals,
      capitalRecord,
      owlCardsResponse,
      missingConfirmationsList,
      pensionRecord,
      filingState,
    ] = await Promise.all([
      this.interviewRepo.findAllForUserAndYear(userId, taxYear),
      this.interviewRepo.findAllForUserAndYear(userId, taxYear - 1),
      this.lstbRepo.findForUserAndYear(userId, taxYear),
      this.chRepo.findForUserAndYear(userId, taxYear),
      this.commuteRepo.findForUserAndYear(userId, taxYear),
      this.childRepo.listForUserAndYear(userId, taxYear),
      this.rentalRepo.listForUserAndYear(userId, taxYear),
      this.capitalRepo.findForUserAndYear(userId, taxYear),
      this.owlModeService.getAdvisorCards(userId, taxYear),
      this.confirmationService.missing(userId, taxYear),
      this.pensionRepo.findForUserAndYear(userId, taxYear),
      tryFilingState(this.history, userId, taxYear),
    ])

    const answerMap = answersFrom(currentYearAnswers)
    const lastYearMap = answersFrom(lastYearAnswers)
    const rawProfession = answerMap['beruf']
    const profession = (PROFESSION_VALUES as readonly string[]).includes(rawProfession ?? '')
      ? (rawProfession as Profession)
      : undefined

    const homeOfficeDays =
      commuteRecord && (commuteRecord.homeOfficeDaysKnown === true || commuteRecord.homeOfficeDays > 0)
        ? commuteRecord.homeOfficeDays
        : homeOfficeDaysFromInterview(answerMap)

    const wageFacts = (): Pick<CaseDigest, 'lstbPersonA' | 'crossBorder'> => {
      return {
        lstbPersonA: {
          grossWageEur: parseNum(wageText(lstbRecord?.bruttoarbeitslohn)),
          wageTaxEur: parseNum(wageText(lstbRecord?.lohnsteuer)),
          socialSecurityEur: parseNum(wageText(lstbRecord?.sozialversicherung)),
        },
        crossBorder: {
          isCrossBorderCh: answerMap['ausland'] === 'Ja, in die Schweiz',
          grossWageChf: statementFrancs(chRecord?.fields['bruttolohn-total']),
          withholdingTaxChf: statementFrancs(chRecord?.fields['quellensteuer']),
          pillar3aChf: statementFrancs(chRecord?.saeule3aChf),
          healthInsuranceChf: statementFrancs(chRecord?.krankenkasseChf),
          ...(isDailyBenefitSource(chRecord?.nGre?.taggeldQuelle) ? { dailyBenefitSource: chRecord.nGre.taggeldQuelle } : {}),
          dailySicknessBenefitChf: statementFrancs(chRecord?.nGre?.krankentaggeldChf),
          nonReturnDays: parseNum(answerMap['ch-nichtrueckkehrtage']),
        },
      }
    }
    const expenseFacts = (): Pick<CaseDigest, 'catalogExpenses'> => {
      return {
        catalogExpenses: {
          hasTraining: answerMap['fortbildung'] === 'Ja' || answerMap['katalog_fortbildung'] === 'ja',
          trainingCostsEur: answerMap['fortbildung'] === 'Ja' ? amountFromAnswer(answerMap['fortbildung-kosten']) : null,
          relocationCostsEur: answerMap['umzug'] === 'Ja' ? amountFromAnswer(answerMap['umzug-kosten']) : null,
          donationsEur:
            answerMap['spenden'] === 'Ja'
              ? amountFromAnswer(answerMap['spenden-betrag'])
              : amountFromAnswer(answerMap['katalog_spenden']),
          selfPaidKvPvEur: answerMap['kv-pv'] === 'Ja' ? amountFromAnswer(answerMap['kv-pv-betrag']) : null,
          riesterEur: answerMap['riester'] === 'Ja' ? amountFromAnswer(answerMap['riester-betrag']) : null,
          doubleHouseholdRentEur: answerMap['dhf'] === 'Ja' ? amountFromAnswer(answerMap['dhf-miete']) : null,
          workExpenses: {
            professionalBodiesEur: commuteRecord?.professionalBodiesEur == null ? null : euroFromCents(commuteRecord.professionalBodiesEur),
            workEquipmentEur: commuteRecord?.workEquipmentEur == null ? null : euroFromCents(commuteRecord.workEquipmentEur),
            accountFeesEur: commuteRecord?.accountFeesEur == null ? null : euroFromCents(commuteRecord.accountFeesEur),
            otherWorkExpensesEur: commuteRecord?.otherWorkExpensesEur == null ? null : euroFromCents(commuteRecord.otherWorkExpensesEur),
          },
          childcareDeductionEur: euroFromCents(asCents(children.reduce((sum, k) => sum + childcareDeductionCents(taxYear, k.childcareEur, k.geburtsdatum), 0))),
        },
      }
    }
    const digest: CaseDigest = {
      taxYear,
      filingStatus: answerMap['partner'] === 'Ja' ? 'zusammen' : 'einzel',
      profession,
      ...wageFacts(),
      commuteAndWorkdays: {
        // The Arbeitstage mask counts the year's own calendar, holidays and leave; the interview's answer is the fallback.
        workdays: commuteRecord && commuteIncomplete(commuteRecord) ? null : workdaysFromMask(taxYear, commuteRecord) ?? parseNum(answerMap['tage']) ?? 220,
        claimHomeOffice: commuteRecord?.claimHomeOffice ?? null,
        travelDays: commuteRecord?.travelDays ?? null,
        homeOfficeAnswer: answerMap['homeoffice'] ?? null,
        homeOfficeDays,
        distanceKm: commuteRecord?.oneWayKm ?? null,
        ...savedCommute(taxYear, commuteRecord),
        meansOfTransport: { transport: commuteRecord?.transport ?? null, secondTransport: commuteRecord?.secondTransport ?? null },
      },
      ...expenseFacts(),
      childrenCount: children.length,
      childrenAges: children.map((child) => ageAtEndOfYear(child.geburtsdatum, taxYear)).filter((age): age is number => age !== null),
      rentalObjectsCount: rentals.length,
      capitalGainEur: typeof capitalRecord?.kapitalertraege === 'number' ? euroFromCents(capitalRecord.kapitalertraege) : null,
      priorYearComparison: {
        donationsEur: amountFromAnswer(lastYearMap['spenden-betrag']) ?? amountFromAnswer(lastYearMap['katalog_spenden']),
      },
      openOwlHints: owlCardsResponse.cards.map((c) => ({
        id: c.id,
        fingerprint: c.fingerprint,
        title: c.title,
        message: c.message,
        sourceId: c.sourceId,
        amountCent: c.amountEur,
      })),
      printoutMissingFields: missingConfirmationsList,
      estimatedRefundEur: null,
      interviewChoices: interviewChoices(answerMap),
      answeredBasis: (['job', 'ausland'] as const).filter((id) => (answerMap[id] ?? '') !== ''),
      answeredGates: Object.fromEntries(YES_NO_GATE_IDS.filter((id) => (answerMap[id] ?? '') !== '').map((id) => [id, answerMap[id]!])),
      furtherFacts: {
        ...furtherFactsOf(taxYear, answerMap, pensionRecord, rentals, capitalRecord, filingState),
        leave: commuteRecord && commuteRecord.workdays.length > 0 ? { vacationDays: commuteRecord.vacationDays, sickDays: commuteRecord.sickDays } : null,
      },
    }

    // Security gate: verify CaseDigest is 100% free of Steuer-IDs, IBANs, and personal keys
    checkPiiFree(digest)

    return digest
  }
}

type Rental = Awaited<ReturnType<RentalRepository['listForUserAndYear']>>[number]
type CapitalRecord = Awaited<ReturnType<CapitalRepository['findForUserAndYear']>>

/** Sum of the entered figures; null while none of them is entered. */
function interviewChoices(answers: Readonly<Record<string, string>>) {
  const values: Record<string, string> = {}
  function keep(id: string, allowed: readonly string[]) {
    const value = answers[id]
    if (value && allowed.includes(value)) values[id] = value
  }
  keep('job', JOB_VALUES)
  keep('ausland', FOREIGN_VALUES)
  if (values.ausland === 'Ja, in die Schweiz') keep('de-job', GERMAN_JOB_VALUES)
  if (answers.partner === 'Ja' || answers.familienstand === 'Verheiratet') {
    keep('partner-job', PARTNER_JOB_VALUES)
    if (values['partner-job'] === 'Angestellt' || values['partner-job'] === 'Beides') {
      keep('partner-ausland', PARTNER_FOREIGN_VALUES)
      if (values['partner-ausland'] === 'Ja, in die Schweiz') keep('partner-de-job', GERMAN_JOB_VALUES)
    }
  }
  keep('einkuenfte', INCOME_VALUES)
  keep('spenden', YES_NO_VALUES)
  return values
}

function rentTotal(values: readonly (Cents | 'unklar' | null | undefined)[]): number | null {
  const amounts = values.filter((x): x is Cents => typeof x === 'number')
  return amounts.length ? euroFromCents(asCents(amounts.reduce((sum, value) => sum + value, 0))) : null
}

function sumEntered(values: readonly (number | null)[]): number | null {
  const entered = values.filter((value): value is number => value !== null)
  return entered.length === 0 ? null : entered.reduce((sum, value) => sum + value, 0)
}

/** A yes answer with its amount; null when the answer is not yes or the amount is not entered. */
const amountIfYes = (answers: Readonly<Record<string, string>>, gate: string, amount: string): number | null =>
  answers[gate] === 'Ja' ? amountFromAnswer(answers[amount]) : null

/** The rest of the case in figures (#501 follow-up): no name, no address, no identifier. */
export function furtherFactsOf(
  taxYear: number,
  answers: Readonly<Record<string, string>>,
  pension: PensionRecord | null,
  rentals: readonly Rental[],
  capital: CapitalRecord,
  state?: { readonly filed: boolean; readonly assessed: boolean },
): CaseFurtherFacts {
  const supported = isSupportedIncomeTaxYear(taxYear)
  return {
    answeredQuestions: Object.keys(answers).length,
    filingStatusAnswered: answers['partner'] !== undefined || answers['familienstand'] !== undefined,
    singleParent: answers['alleinerziehend'] === 'Ja',
    pension: pension && (pension.rentenart !== null || pension.jahresbetrag !== null) ? { kind: pension.rentenart, annualEur: typeof pension?.jahresbetrag === 'number' ? euroFromCents(pension.jahresbetrag) : null } : null,
    rentals: {
      rentEur: rentTotal(rentals.map((rental) => rental.mieteinnahmen)),
      expensesEur: rentTotal(rentals.map((rental) => rental.werbungskosten)),
      loanInterestEur: rentTotal(rentals.map((rental) => rental.schuldzinsen)),
    },
    capital: {
      withheldTaxCent: typeof capital?.kapitalertragsteuer === 'number' ? capital.kapitalertragsteuer : null,
      saverAllowanceUsedCent: typeof capital?.sparerPauschbetrag === 'number' ? capital.sparerPauschbetrag : null,
      depot: answers['kap-depot'] ?? null,
    },
    sideJobGrossEur: amountIfYes(answers, 'nebenjob', 'nebenjob-brutto'),
    wageReplacementEur: amountIfYes(answers, 'lohnersatz', 'lohnersatz-betrag'),
    severanceEur: amountIfYes(answers, 'abfindung', 'abfindung-betrag'),
    healthCostsEur: amountFromAnswer(answers['gesundheit-betrag']),
    householdServicesEur: sumEntered(['haushalt-dienstleistung-betrag', 'haushalt-handwerker-betrag', 'haushalt-minijob-betrag'].map((id) => amountFromAnswer(answers[id]))),
    ...(state?.filed ? { returnStatus: state.assessed ? 'assessed' as const : 'filed' as const } : {}),
    filingDeadline: !state?.filed && supported ? filingDeadlineFor(taxYear) : null,
    voluntaryFilingDeadline: !state?.filed && supported ? voluntaryFilingDeadlineFor(taxYear) : null,
  }
}

/** The same caps, periods and actual travel days as the estimate. Never include a workplace address. */
function savedCommute(year: number, route: CommuteInputs | null): Pick<CaseDigest['commuteAndWorkdays'], 'storedWays' | 'savedAllowance'> {
  if (!route) return {}
  const storedWays = hasSecondWay(route) ? 2 : 1
  if (route.oneWayKm == null || !isSupportedIncomeTaxYear(year)) return { storedWays }
  const parts = workExpensePartsCents(year, route, {})
  const calendar = parts && commuteCalendarByWay(year, route)
  if (!parts || !calendar) return { storedWays }
  return {
    storedWays,
    savedAllowance: {
      commuteDays: calendar.reduce((days, way) => days + way.commuteDays, 0),
      commuteCents: parts.fahrtweg,
      homeOfficeCents: parts.homeoffice,
    },
  }
}

/** Working days of the year as the Arbeitstage mask counts them, the same figure the estimate uses; null without the mask. */
function workdaysFromMask(taxYear: number, commute: Awaited<ReturnType<CommuteRepository['findForUserAndYear']>>): number | null {
  if (!commute || commute.workdays.length === 0 || !commuteCalendarByWay(taxYear, commute)) return null
  try {
    const days = calculateWorkdays({ ...commute, year: taxYear, publicHolidays: effectivePublicHolidays(taxYear, commute) })
    return days.kind === 'bestimmt' && typeof days.workdays === 'number' ? days.workdays : null
  } catch {
    return null
  }
}
