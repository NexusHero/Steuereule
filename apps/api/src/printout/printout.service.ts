import { emptyMasterData, interviewMaritalStatus } from '../master-data/household.js'
import { Inject, Injectable, Optional } from '@nestjs/common'
import { NotFoundError, PaymentRequiredError, UnprocessableError } from '../common/domain-error.js'
import {
  YEAR_INDEPENDENT,
  amountFromAnswer,
  calculateWorkdays,
  missingConfirmations,
  commuteIncomplete,
  countsInterviewHealthInsurance,
  healthInsuranceFromAnswers,
  classifyCapitalDepot,
  type HealthInsurance,
  effectivePublicHolidays,
  commuteDaysByWay,
  weekdaysInPeriod,
  deserializeRentalRepairs,
  immediatelyDeductibleRepairsEur,
} from '@steuereule/core'
import { waysToWork } from '../commute/ways-to-work.js'
import type { CommuteInputs } from '../commute/commute.repository.js'
import { AuditService } from '../audit/audit.service.js'
import { appendReadAudit, jointPartnerOf } from '../common/read-audit.js'
import { crossBorderStatusFromAnswers } from '../ch-salary-certificate/salary-certificate-data.js'
import type { CrossBorderSalaryStatementRecord } from '../ch-salary-certificate/ch-salary-certificate.repository.js'
import { UnlockService } from '../unlock/unlock.service.js'
import { PROVENANCE_REPOSITORY, type ProvenanceRepository } from '../marking/marking.repository.js'
import { religionForReturn } from '../master-data/master-data.repository.js'
import { TAX_CASE_READER, type TaxCaseReader, type TaxCaseRecords } from '../tax-case/tax-case.reader.js'
import { PERSON_B_CONSENT_MISSING } from '../common/partner-consent-missing.js'
import { childAllowancesEur } from '../children/swiss-allowance.js'
import { isFieldKind, type FieldKind, type FilledReturnState } from './filled-return.js'
import { fillInForms, lineNumbersOf } from './fill-in-lines.js'
import { liveForms, type LiveForm, type LiveFormWithLines } from './live-values.js'
import { PRINTOUT_ESTIMATE, type PrintoutEstimate } from './printout-estimate.port.js'
import { buildPrintoutSummary } from './printout-summary.js'
import { prependSummary, renderSummary } from './summary-renderer.js'
import { printoutValues, type ChildGapField, type CommuteFacts, type ChSalaryCertificateFacts, type LifeSituationFacts, type PersonBFacts } from './printout-values.js'
import {
  FIELD_SETS,
  type FieldSet,
  FORM_ORDER,
  findOverflows,
  findUnprintable,
  forYear,
  loadAcroFormTemplateBytes,
  renderForms,
  OverflowError,
  UnprintableError,
  type FieldValues,
} from './form-renderer.js'

export const TEMPLATES_BASE = Symbol('VORLAGEN_BASIS')
export const ACROFORM_TEMPLATES_BASE = Symbol('ACROFORM_VORLAGEN_BASIS')
/** What stops the printout, and what only belongs on it for a refund. */
export interface PrintoutCheck {
  readonly missing: string[]
  readonly missingChildFields: ChildGapField[]
  /** Missing, but not needed for this return: the IBAN while the estimate is a payment throughout. */
  readonly hints: string[]
}

/** The Formular-Ausdruck: the paid, printable return for one tax year. */
@Injectable()
export class PrintoutService {
  constructor(
    @Inject(TAX_CASE_READER) private readonly cases: TaxCaseReader,
    @Inject(PROVENANCE_REPOSITORY) private readonly markings: ProvenanceRepository,
    @Inject(UnlockService) private readonly unlock: UnlockService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(TEMPLATES_BASE) private readonly templatesBase: URL,
    @Inject(ACROFORM_TEMPLATES_BASE) private readonly acroFormTemplatesBase: URL = new URL('../vordrucke-acroform/', templatesBase),
    @Optional() @Inject(PRINTOUT_ESTIMATE) private readonly estimate?: PrintoutEstimate,
  ) {}

  async loadAcroFormTemplate(year: number, formular: string): Promise<Uint8Array> {
    const fieldSet = FIELD_SETS[year]
    if (!fieldSet) throw new NotFoundError('VORDRUCKE_MISSING', `No Vordrucke are available for tax year ${year} yet.`)
    if (!FORM_ORDER.includes(formular) || !(formular in fieldSet.vorlagen)) {
      throw new NotFoundError('VORDRUCK_UNKNOWN', `Unknown Vordruck "${formular}" for tax year ${year}.`)
    }
    const yearDir = new URL(`${year}/`, this.acroFormTemplatesBase)
    return loadAcroFormTemplateBytes(yearDir, formular)
  }

  async check(userId: string, year: number): Promise<PrintoutCheck> {
    const { collected, missing, hints } = await this.returnState(userId, year)
    const { values, instances, missingChildFields } = collected
    // A value too long for its box (at the 10 pt the forms require) would fail only after payment: once
    // nothing else is missing, it is named here, as „zuLang.<field>“, so the user shortens it first (ADR-0085).
    if (missing.length > 0) return { missing, missingChildFields, hints }
    // A character the forms cannot print (outside WinAnsi) is named as „nichtDruckbar.<field>“, before the length
    // check, which cannot measure such a value.
    const unprintable = await findUnprintable(FIELD_SETS[year]!, forYear(year, values), this.instancesForYear(year, instances))
    if (unprintable.length > 0) return { missing: unprintable.map((id) => `nichtDruckbar.${id}`), missingChildFields, hints }
    return { missing: (await this.tooLong(year, values, instances)).map((id) => `zuLang.${id}`), missingChildFields, hints }
  }

  /**
   * The collected return of a year with what stops it: the one state the check, the paid PDF and the
   * electronic transmission all start from (ADR-0127 §2), so the ways of filing never disagree on it.
   */
  private async returnState(userId: string, year: number) {
    if (!FIELD_SETS[year]) throw new NotFoundError('VORDRUCKE_MISSING', `No Vordrucke are available for tax year ${year} yet.`)
    const collected = await this.collect(userId, year)
    return { collected, ...(await this.blockers(userId, year, collected.missing)) }
  }

  /**
   * The filled return for a way of filing other than the printout (ADR-0127 §2): the same values, split into
   * the copies the printout prints, and the same blockers. Free of anything paper-specific and of the payment;
   * the caller names the audit resource of its read.
   */
  async filledReturn(userId: string, year: number, auditResource: string): Promise<FilledReturnState> {
    const { collected, missing, hints } = await this.returnState(userId, year)
    const { coupling } = await this.cases.read(userId, year, ['coupling'])
    await appendReadAudit(this.audit, userId, auditResource, [jointPartnerOf(coupling, userId)])
    const forms = liveForms(year, FIELD_SETS[year]!, collected.values, collected.instances, 'entityIds' in collected ? collected.entityIds : {})
    return { filled: { taxYear: year, forms, kinds: kindsOf(FIELD_SETS[year]!, forms), persons: 'persons' in collected ? collected.persons : [] }, missing, hints }
  }

  /**
   * The one rule for what stops the printout, shared by the check and the gate of the PDF so the two never
   * disagree (real-data run: paid on a green check, then refused). The IBAN is only needed for a refund: a
   * return that ends in a payment throughout the estimate's range prints without it, and it is a hint.
   */
  private async blockers(userId: string, year: number, collectedMissing: readonly string[]): Promise<{ missing: string[]; hints: string[] }> {
    const hints = collectedMissing.includes('iban') && (await this.endsInPayment(userId, year)) ? ['iban'] : []
    return { missing: collectedMissing.filter((code) => !hints.includes(code)), hints }
  }

  /**
   * The check as the user reads it (the endpoint), with its READ row. `check` is also run inside the
   * checkout, the owl's case digest and the MCP tools, which keep their own audit rows.
   */
  async checkForUser(userId: string, year: number): Promise<PrintoutCheck> {
    const result = await this.check(userId, year)
    const { coupling } = await this.cases.read(userId, year, ['coupling'])
    await appendReadAudit(this.audit, userId, 'ausdruck-pruefung', [jointPartnerOf(coupling, userId)])
    return result
  }

  /** Whether the estimate is a payment over its whole range; unknown or open counts as a possible refund. */
  private async endsInPayment(userId: string, year: number): Promise<boolean> {
    if (!this.estimate) return false
    const state = await this.estimate.getState(userId, year).catch(() => null)
    return state?.kind === 'spanne' && state.result !== undefined && state.result.to < 0
  }

  /** The same placement as the renderer, without rendering (API-6): this runs on every open of the check. */
  private async tooLong(year: number, values: FieldValues, instances: Record<string, readonly FieldValues[]> | undefined): Promise<string[]> {
    const overflows = await findOverflows(FIELD_SETS[year]!, forYear(year, values), {
      templatesDirectory: new URL(`${year}/`, this.templatesBase),
      instances: this.instancesForYear(year, instances),
    })
    return [...new Set(overflows)]
  }

  private instancesForYear(year: number, instances: Record<string, readonly FieldValues[]> | undefined): Record<string, readonly FieldValues[]> | undefined {
    return instances ? Object.fromEntries(Object.entries(instances).map(([form, list]) => [form, list.map((v) => forYear(year, v))])) : instances
  }

  private render(year: number, values: FieldValues, instances: Record<string, readonly FieldValues[]> | undefined, editable: boolean): Promise<Uint8Array> {
    return renderForms(FIELD_SETS[year]!, forYear(year, values), {
      templatesDirectory: new URL(`${year}/`, this.templatesBase),
      instances: this.instancesForYear(year, instances),
      editable,
    })
  }

  /**
   * The values of every printed copy for the live form view. Shown before payment: only the PDF is
   * paid (ADR-0050); the check before payment (ADR-0085) shows what is missing the same way.
   */
  async liveValues(
    userId: string,
    year: number,
    /** The user's assistant reads its own figures line by line (`vordruck_zeilen`); the user's form view does not show unconfirmed ones. */
    options: { readonly withUnconfirmed?: boolean } = {},
  ): Promise<{ forms: LiveFormWithLines[]; unconfirmed: string[] }> {
    const fieldSet = FIELD_SETS[year]
    if (!fieldSet) throw new NotFoundError('VORDRUCKE_MISSING', `No Vordrucke are available for tax year ${year} yet.`)
    const { coupling: link } = await this.cases.read(userId, year, ['coupling'])
    // ADR-0054: Person A prints the couple's return; Person B has no copy of their own to show.
    if (link?.filingType === 'zusammen' && link.personAUserId !== userId) return { forms: [], unconfirmed: [] }
    // Unconfirmed values count as open (ADR-0052 §6, MCP-24): the form view shows none of them until the user confirmed.
    const unconfirmed = await this.unconfirmed(userId, year, link)
    if (unconfirmed.length > 0 && options.withUnconfirmed !== true) return { forms: [], unconfirmed }
    const { values, instances, entityIds } = await this.collectValues(userId, year)
    await this.audit.append({ userId, action: 'READ', resource: 'ausdruck-werte' })
    const forms = liveForms(year, fieldSet, values, instances, entityIds)
    return { forms: forms.map((form) => ({ ...form, instances: form.instances.map((copy) => ({ ...copy, lines: lineNumbersOf(year, copy.values) })) })), unconfirmed }
  }

  /**
   * The copies the paper printout would print, for the ELSTER fill-in help (ADR-0101 §16): the same
   * facts and the same `printoutValues`, for every year the app offers, printed or not. The records
   * behind per-record copies are named so the help can tell two Anlagen Kind apart.
   */
  async fillInValues(userId: string, year: number): Promise<{ forms: LiveForm[]; names: Readonly<Record<string, string | null>>; unconfirmed: string[] }> {
    const { coupling: link } = await this.cases.read(userId, year, ['coupling'])
    // ADR-0054: Person A files the couple's return; Person B has no return of their own to type in.
    if (link?.filingType === 'zusammen' && link.personAUserId !== userId) return { forms: [], names: {}, unconfirmed: [] }
    // What the user types into ELSTER is what the printout would print (MCP-24): nothing unconfirmed, as for the PDF.
    const unconfirmed = await this.unconfirmed(userId, year, link)
    if (unconfirmed.length > 0) return { forms: [], names: {}, unconfirmed }
    const { values, instances, entityIds, names } = await this.collectValues(userId, year)
    return { forms: fillInForms(year, values, instances, entityIds), names, unconfirmed }
  }

  /** The Vordruck a field id belongs to in a tax year, or null when that year has no such field. */
  formOfField(year: number, fieldId: string): string | null {
    return FIELD_SETS[year]?.felder.find((field) => field.id === fieldId)?.formular ?? null
  }

  async startCheckout(userId: string, year: number): Promise<{ checkoutUrl: string }> {
    const { missing } = await this.check(userId, year)
    if (missing.length > 0) {
      throw new UnprocessableError('PRINTOUT_INCOMPLETE', 'Für den Ausdruck fehlen noch Angaben.', undefined, { missing })
    }
    return this.unlock.startCheckout(userId, year)
  }

  /**
   * What a paid, complete return is printed from. One gate for the printout and for its summary alone:
   * unpaid, incomplete or held back for a partner's consent, neither is written.
   */
  private async paidAndComplete(userId: string, year: number): Promise<Awaited<ReturnType<PrintoutService['collect']>>> {
    if (!FIELD_SETS[year]) throw new NotFoundError('VORDRUCKE_MISSING', `No Vordrucke are available for tax year ${year} yet.`)

    if ((await this.unlock.status(userId, year)) !== 'freigeschaltet') {
      throw new PaymentRequiredError('PRINTOUT_NOT_UNLOCKED', `Der Ausdruck für ${year} ist noch nicht freigeschaltet.`)
    }

    const { collected, missing } = await this.returnState(userId, year)
    if (missing.length > 0) {
      throw new UnprocessableError('PRINTOUT_INCOMPLETE', 'Für den Ausdruck fehlen noch Angaben.', undefined, { missing })
    }
    return collected
  }

  /** The SteuerEule summary on its own, without the Vordrucke: for the user's files, a partner or an advisor. */
  async summary(userId: string, year: number): Promise<Uint8Array> {
    const collected = await this.paidAndComplete(userId, year)
    const pdf = await this.summaryPages(userId, year, collected)
    await this.audit.append({ userId, action: 'READ', resource: 'ausdruck' })
    return pdf
  }

  async create(userId: string, year: number, { editable = false }: { editable?: boolean } = {}): Promise<Uint8Array> {
    const collected = await this.paidAndComplete(userId, year)
    const { values, instances } = collected

    try {
      const forms = await this.render(year, values, instances, editable)
      const pdf = await prependSummary(forms, await this.summaryPages(userId, year, collected))
      await this.audit.append({ userId, action: 'READ', resource: 'ausdruck' })
      return pdf
    } catch (error) {
      if (error instanceof OverflowError) {
        throw new UnprocessableError('PRINTOUT_VALUE_TOO_LONG', 'Eine Angabe ist zu lang für ihr Feld.', undefined, { tooLong: error.fields })
      }
      if (error instanceof UnprintableError) {
        throw new UnprocessableError('PRINTOUT_VALUE_UNPRINTABLE', 'Eine Angabe enthält Zeichen, die der Vordruck nicht drucken kann.', undefined, { unprintable: error.fields })
      }
      throw error
    }
  }

  /**
   * The SteuerEule summary that leads the paid printout: the estimate's result step by step, then what the
   * Vordrucke behind it say, line by line. For the user's files, not part of the return.
   */
  private async summaryPages(userId: string, year: number, collected: Awaited<ReturnType<PrintoutService['collect']>>): Promise<Uint8Array> {
    const estimate = this.estimate ? await this.estimate.getState(userId, year).catch(() => null) : null
    const entityIds = 'entityIds' in collected ? collected.entityIds : {}
    return renderSummary(
      buildPrintoutSummary({
        taxYear: year,
        // The calendar day in Germany, where the return is filed.
        createdOn: new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' }),
        persons: 'persons' in collected ? collected.persons : [],
        estimate,
        forms: fillInForms(year, forYear(year, collected.values), this.instancesForYear(year, collected.instances), entityIds),
        names: 'names' in collected ? collected.names : {},
      }),
    )
  }

  /**
   * What holds the return back before any value is shown or printed: unconfirmed assistant values of either
   * person, and (decision 3) a joint year Person B has not agreed to, whose figures this account may not read.
   */
  private async unconfirmed(userId: string, year: number, link: TaxCaseRecords['coupling']): Promise<string[]> {
    const years = [year, YEAR_INDEPENDENT]
    const own = missingConfirmations((await this.markings.listForUserAndYears(userId, years)).map((k) => ({ ...k, value: null })))
    if (link?.personBWithheld) return [...own, PERSON_B_CONSENT_MISSING]
    const personBUserId = link?.filingType === 'zusammen' && link.personBUserId ? link.personBUserId : null
    if (personBUserId === null) return own
    const personB = missingConfirmations((await this.markings.listForUserAndYears(personBUserId, years)).map((k) => ({ ...k, value: null })))
    return personB.length > 0 ? [...own, 'unbestaetigt.personB'] : own
  }

  private async collect(userId: string, year: number) {
    const { coupling: link } = await this.cases.read(userId, year, ['coupling'])
    // ADR-0054: a couple files one return, printed by Person A. Person B sees it but never prints a
    // second one with themselves as Person A.
    if (link?.filingType === 'zusammen' && link.personAUserId !== userId) {
      return { values: {}, instances: {}, missing: ['personADruckt'], missingChildFields: [] }
    }
    // Independent reads, one round (OPS-4).
    const [values, unconfirmed] = await Promise.all([this.collectValues(userId, year), this.unconfirmed(userId, year, link)])
    return { ...values, missing: [...values.missing, ...unconfirmed] }
  }

  private async partnerForPrint(year: number, link: TaxCaseRecords['coupling']) {
    let openCommuteB = false
    let openWorkplaceB = false
    let personBFacts: PersonBFacts | null = null
    let spouseChRecord: TaxCaseRecords['salaryStatement'] = null
    if (link?.filingType === 'zusammen' && link.personBUserId) {
      const spouseId = link.personBUserId
      const {
        profile: spouseProf,
        masterData: spouseSd,
        wageTaxCertificate: spouseLstb,
        pension: spousePension,
        salaryStatement: spouseCh,
        commute: spouseCommute,
        interviewRows: spouseInterview,
      } = await this.cases.read(spouseId, year, ['profile', 'masterData', 'wageTaxCertificate', 'pension', 'salaryStatement', 'commute', 'interviewRows'])
      spouseChRecord = spouseCh
      const spouseAnswers: Record<string, string> = {}
      for (const row of spouseInterview) spouseAnswers[row.questionId] = row.value
      openWorkplaceB = missingWorkplace(year, spouseCommute)
      openCommuteB = !!spouseCommute && commuteIncomplete(spouseCommute)
      personBFacts = {
        firstName: spouseProf?.firstName ?? null,
        lastName: spouseProf?.lastName ?? null,
        steuerId: spouseProf?.steuerId ?? null,
        geburtsdatum: spouseSd?.geburtsdatum ?? null,
        religion: religionForReturn(spouseSd),
        beruf: spouseSd?.beruf ?? null,
        lohnsteuer: spouseLstb?.lohnsteuer ?? null,
        bruttoarbeitslohn: spouseLstb?.bruttoarbeitslohn ?? null,
        pension: spousePension ? { rentenart: spousePension.rentenart, jahresbetrag: spousePension.jahresbetrag } : null,
        chSalaryCertificate: chSalaryCertificateFacts(spouseCh, spouseAnswers),
        commute: commuteFacts(year, spouseCommute),
        healthInsurance: healthInsurances(spouseAnswers, spouseCh),
        lifeSituations: lifeSituationsFrom(spouseAnswers),
      }
    }
    return { openCommuteB, openWorkplaceB, personBFacts, spouseChRecord }
  }

  private async collectValues(userId: string, year: number) {
    const {
      profile,
      masterData: storedMasterData,
      wageTaxCertificate: lstb,
      pension,
      capital,
      rentals: properties,
      salaryStatement: ch,
      children: kinder,
      coupling: link,
      interviewRows,
      commute,
    } = await this.cases.read(userId, year, ['profile', 'masterData', 'wageTaxCertificate', 'pension', 'capital', 'rentals', 'salaryStatement', 'children', 'coupling', 'interviewRows', 'commute'])

    const answers: Record<string, string> = {}
    for (const row of interviewRows) answers[row.questionId] = row.value

    // A confirmed interview answer is equally usable after an MCP or chat entry. Derive it only for
    // this return, without a write on read, so undo, other years and an explicit filing choice remain intact.
    let masterData = storedMasterData
    const status = interviewMaritalStatus(answers.familienstand)
    if (!masterData?.familienstand && status && (await this.markings.find(userId, year, 'interview.familienstand'))?.confirmed) {
      masterData = { ...(masterData ?? emptyMasterData()), familienstand: status }
    }

    const { openCommuteB, openWorkplaceB, personBFacts, spouseChRecord } = await this.partnerForPrint(year, link)

    const rentalFacts = properties.map((obj, i) => ({
      sequenceNumber: String(i + 1),
      strasse: [obj.strasse, obj.hausnummer].filter(Boolean).join(' ') || null,
      plz: obj.plz ?? null,
      city: obj.city ?? null,
      livingArea: obj.livingArea ?? null,
      mieteinnahmen: obj.mieteinnahmen,
      anschaffungskosten: obj.anschaffungskosten,
      baujahr: obj.baujahr,
      werbungskosten: obj.werbungskosten,
      acquisitionDate: obj.anschaffungsdatum ?? null,
      depreciationStatement: obj.depreciationStatement ?? null,
      depreciationAsLastYear: obj.depreciationAsLastYear ?? null,
      umlagen: obj.umlagen ?? null,
      schuldzinsen: obj.schuldzinsen ?? null,
      einheiten: obj.einheiten ?? null,
      anteilA: obj.anteilA ?? null,
      erhaltungsaufwand: immediatelyDeductibleRepairsEur({
        repairs: deserializeRentalRepairs(obj.erhaltungsaufwand),
        acquiredOn: obj.anschaffungsdatum ?? null,
        buildingCostEur: Number(/^\d+$/.test(obj.anschaffungskosten ?? '') ? obj.anschaffungskosten : 0),
        taxYear: year,
      }),
    }))

    // The Swiss Kinderzulage per child: its own amount or its share of the paying parent's (ADR-0088).
    const allowances = childAllowancesEur(kinder, ch, spouseChRecord)
    const childrenFacts = kinder.map((k, i) => {
      const swissFamilyAllowanceEur = allowances[i] != null ? String(allowances[i]) : null
      return {
        sequenceNumber: String(i + 1),
        firstName: k.firstName,
        lastName: k.lastName,
        geburtsdatum: k.geburtsdatum,
        taxId: k.taxId,
        childBenefitClaimEur: k.childBenefitClaimEur,
        swissFamilyAllowanceEur,
        kinship: k.kinship,
        kinshipB: k.kinshipB,
        familyBenefitsOffice: k.familyBenefitsOffice,
        domesticResidenceAllYear: k.domesticResidenceAllYear,
        otherParent: k.otherParent,
        otherParentName: k.otherParentName,
        otherParentBirthDate: k.otherParentBirthDate,
        otherParentAddress: k.otherParentAddress,
        otherParentKind: k.otherParentKind,
        otherParentDiedOn: k.otherParentDiedOn,
        registeredWithMeAllYear: k.registeredWithMeAllYear,
        childBenefitToMeAllYear: k.childBenefitToMeAllYear,
        healthBasicEur: k.healthBasicEur,
        healthInsuranceAbroad: k.healthInsuranceAbroad ?? null,
        childcareEur: k.childcareEur ?? null,
        childcareProvider: k.childcareProvider ?? null,
        childcareFrom: k.childcareFrom ?? null,
        childcareTo: k.childcareTo ?? null,
        careEur: k.careEur,
      }
    })

    const donationsAmount = amountFromAnswer(answers['spenden-betrag'])

    const deductions = () => {
      return {
        specialExpenses: donationsAmount !== null ? { donations: String(donationsAmount) } : null,
        healthInsurance: healthInsurances(answers, ch),
        singleParent: {
          otherPerson: answers['ae-weitere-person'] ?? null,
          householdCommunity: answers['ae-haushaltsgemeinschaft'] ?? null,
        },
        householdAndHealth: {
          healthCostsEur: answers['gesundheit-gate'] === 'Ja' ? amountOf(answers['gesundheit-betrag']) : null,
          healthReimbursedEur: answers['gesundheit-gate'] === 'Ja' ? amountOf(answers['gesundheit-erstattung']) : null,
          minijobEur: answers['haushalt-gate'] === 'Ja' ? amountOf(answers['haushalt-minijob-betrag']) : null,
          servicesEur: answers['haushalt-gate'] === 'Ja' ? amountOf(answers['haushalt-dienstleistung-betrag']) : null,
          craftsmenLabourEur: answers['haushalt-gate'] === 'Ja' ? amountOf(answers['haushalt-handwerker-betrag']) : null,
          craftsmenInvoicesEur: answers['haushalt-gate'] === 'Ja' ? amountOf(answers['haushalt-handwerker-rechnungsbetrag']) : null,
        },
        riester:
          answers['riester'] === 'Ja'
            ? { kind: answers['riester-art'] ?? null, incomeLastYear: answers['riester-einnahmen-vorjahr'] ?? null }
            : null,
      }
    }
    const incomeAndIdentity = () => {
      return {
        taxYear: year,
        profile: {
          firstName: profile?.firstName ?? null,
          lastName: profile?.lastName ?? null,
          steuerId: profile?.steuerId ?? null,
          steuernummer: profile?.steuernummer ?? null,
        },
        masterData: masterData ? { ...masterData, religion: religionForReturn(masterData) } : masterData,
        lohnsteuer: lstb?.lohnsteuer ?? null,
        bruttoarbeitslohn: lstb?.bruttoarbeitslohn ?? null,
        pension: pension ? { rentenart: pension.rentenart, jahresbetrag: pension.jahresbetrag } : null,
        capital: capital
          ? {
              depot: classifyCapitalDepot(answers['kap-depot']).kind,
              kapitalertraege: capital.kapitalertraege,
              sparerPauschbetrag: capital.sparerPauschbetrag,
              kapitalertragsteuer: capital.kapitalertragsteuer,
              solidaritaetszuschlag: capital.solidaritaetszuschlag,
              kirchensteuer: capital.kirchensteuer,
              inhaber: capital.inhaber ?? null,
            }
          : null,
        chSalaryCertificate: chSalaryCertificateFacts(ch, answers),
      }
    }
    const printed = printoutValues({
      ...incomeAndIdentity(),
      rental: rentalFacts.length > 0 ? rentalFacts : null,
      kinder: childrenFacts.length > 0 ? childrenFacts : null,
      link: link ? { filingType: link.filingType, personB: personBFacts } : null,
      ...deductions(),
      commute: commuteFacts(year, commute),
      childrenAnswered: answers['kinder'] !== undefined && answers['kinder'] !== 'Nein',
      lifeSituations: lifeSituationsFrom(answers),
    })
    // Same order as the instances printout-values.ts builds for these forms.
    const entityIds = { 'anlage-kind': kinder.map((k) => k.id), 'anlage-v': properties.map((p) => p.id) }
    const names: Record<string, string | null> = Object.fromEntries([
      ...kinder.map((k) => [k.id, k.firstName ?? null] as const),
      ...rentalFacts.map((r, i) => [properties[i]!.id, r.strasse ?? r.city ?? null] as const),
    ])
    const fullName = (person: { firstName: string | null; lastName: string | null } | null | undefined) => [person?.firstName, person?.lastName].filter(Boolean).join(' ')
    const persons = [fullName(profile), ...(personBFacts ? [fullName(personBFacts)] : [])].filter((name) => name !== '')
    const missing = [...printed.missing]
    if (commute && commuteIncomplete(commute)) missing.push('arbeitswegUnvollstaendig')
    if (openCommuteB) missing.push('arbeitswegUnvollstaendigB')
    if (missingWorkplace(year, commute)) missing.push('homeofficeArbeitsplatz')
    if (openWorkplaceB) missing.push('homeofficeArbeitsplatzB')
    return { ...printed, missing, entityIds, names, persons }
  }
}

function chSalaryCertificateFacts(ch: CrossBorderSalaryStatementRecord | null, answers: Record<string, string>): ChSalaryCertificateFacts | null {
  if (!ch) return null
  return {
    status: crossBorderStatusFromAnswers(answers, ch.taxYear, ch),
    rate: ch.exchangeRateValue,
    grossWageChf: ch.fields['bruttolohn-total'],
    ahvContributionsChf: ch.fields['ahv-beitraege'],
    withholdingTaxChf: ch.fields['quellensteuer'],
    arbeitgeberName: ch.nGre.arbeitgeberName,
    arbeitgeberStrasse: ch.nGre.arbeitgeberStrasse,
    arbeitgeberPlzOrt: ch.nGre.arbeitgeberPlzOrt,
    familienzulagenChf: ch.nGre.familienzulagenImBruttolohn === false ? '0' : ch.nGre.familienzulagenChf,
    krankentaggeldChf: ch.nGre.krankentaggeldChf,
    pkArbeitnehmerChf: ch.nGre.pkArbeitnehmerChf,
    pkArbeitgeberChf: ch.nGre.pkArbeitgeberChf,
    pkArbeitnehmerGesamtChf: ch.fields['berufliche-vorsorge'],
    pkArbeitgeberGesamtChf: ch.nGre.pkArbeitgeberGesamtChf,
    steuerfreiesKrankentaggeldChf: ch.nGre.steuerfreiesKrankentaggeldChf,
    steuerfreiesUnfalltaggeldChf: ch.nGre.steuerfreiesUnfalltaggeldChf,
    taggeldQuelle: ch.nGre.taggeldQuelle,
    krankentaggeldArbeitgeberProzent: ch.nGre.krankentaggeldArbeitgeberProzent,
    krankentaggeldArbeitgeberChf: ch.nGre.krankentaggeldArbeitgeberChf,
    nbuvArbeitgeberProzent: ch.nGre.nbuvArbeitgeberProzent,
    nbuvArbeitgeberChf: ch.nGre.nbuvArbeitgeberChf,
    specialCases: ch.nGre.nGreSonderfaelle,
  }
}

function missingWorkplace(year: number, inputs: CommuteInputs | null) {
  return year >= 2023 && !!inputs?.homeOfficeDays && inputs.claimHomeOffice !== false && inputs.otherWorkplaceAvailable == null
}

function commuteFacts(year: number, inputs: CommuteInputs | null): CommuteFacts | null {
  if (inputs === null) return null
  const workExpenses = {
    professionalBodiesEur: inputs.professionalBodiesEur ?? null,
    professionalBodiesNote: inputs.professionalBodiesNote ?? null,
    workEquipmentEur: inputs.workEquipmentEur ?? null,
    workEquipmentNote: inputs.workEquipmentNote ?? null,
    accountFeesEur: inputs.accountFeesEur ?? null,
    otherWorkExpensesEur: inputs.otherWorkExpensesEur ?? null,
    otherWorkExpensesNote: inputs.otherWorkExpensesNote ?? null,
  }
  const result = calculateWorkdays({
    year,
    workdays: inputs.workdays,
    vacationDays: inputs.vacationDays,
    sickDays: inputs.sickDays,
    homeOfficeDays: inputs.homeOfficeDays,
    publicHolidays: effectivePublicHolidays(year, inputs),
  })
  if (result.kind !== 'bestimmt' || commuteIncomplete(inputs)) return null
  // Two ways after a change of job share the year's commute days by the time each lasted (ADR-0079).
  const ways = waysToWork(inputs)
  const days = commuteDaysByWay(year, inputs.workdays, result.commuteDays, ways)
  const hasFirst = inputs.oneWayKm !== null && inputs.transport !== null
  const secondWay = hasFirst ? ways[1] : ways[0]
  const secondDays = hasFirst ? days[1] : days[0]
  // Annual absences, like derived commute days, are shared by time at each
  // workplace. Explicit journeys are never a weight. Round only once.
  const daysOff = inputs.vacationDays + inputs.sickDays + inputs.homeOfficeDays
  const [firstPeriod = 0, secondPeriod = 0] = ways.map(way => weekdaysInPeriod(year, inputs.workdays, way.from, way.to))
  const firstDaysOff = secondPeriod > 0 ? Math.round(daysOff * firstPeriod / (firstPeriod + secondPeriod)) : daysOff
  return {
    workdaysPerWeek: inputs.workdays.length,
    homeOfficeDays: inputs.claimHomeOffice === false || missingWorkplace(year, inputs) ? 0 : inputs.homeOfficeDays,
    otherWorkplaceAvailable: year === 2022 ? true : inputs.otherWorkplaceAvailable ?? null,
    daysOff: firstDaysOff,
    commuteDays: hasFirst ? (days[0] ?? result.commuteDays) : result.commuteDays,
    oneWayKm: inputs.oneWayKm,
    withCar: inputs.transport === 'pkw',
    workplace: inputs.workplace,
    from: inputs.periodFrom ?? null,
    to: inputs.periodTo ?? null,
    second:
      secondWay && secondDays !== undefined
        ? { daysOff: hasFirst ? daysOff - firstDaysOff : daysOff, commuteDays: secondDays, oneWayKm: secondWay.oneWayKm, withCar: secondWay.withCar, workplace: inputs.secondWorkplace ?? null, from: secondWay.from, to: secondWay.to }
        : null,
    workExpenses,
  }
}

/**
 * Self-paid insurance for the Anlage Vorsorgeaufwand: what the Sonderausgaben interview names, plus a Swiss
 * Krankenkasse from the Grenzgänger mask (foreign, Basisabsicherung, no Krankengeld) converted at the Lohnausweis rate.
 */
function healthInsurances(
  answers: Record<string, string>,
  ch: { krankenkasseChf: string | null; exchangeRateValue: number | null } | null,
): HealthInsurance[] {
  const list: HealthInsurance[] = []
  const chf = ch?.krankenkasseChf ? Number(ch.krankenkasseChf) : 0
  const fromInterview = healthInsuranceFromAnswers(answers)
  // The Swiss insurer of the mask and a foreign one named in the interview are the same policy (ADR-0090).
  if (fromInterview && countsInterviewHealthInsurance(answers, chf > 0)) list.push(fromInterview)
  if (chf > 0 && ch?.exchangeRateValue) {
    list.push({ kind: 'ausland', basicHealthAmount: Math.round(chf * ch.exchangeRateValue), withSickPay: false, careInsuranceAmount: 0, optionalExtrasAmount: 0 })
  }
  return list
}

/** The Lebenslagen and the training of Segment 2 as printout facts (ADR-0090). */
function lifeSituationsFrom(answers: Record<string, string>): LifeSituationFacts {
  return {
    trainingEur: answers['fortbildung'] === 'Ja' ? amountOf(answers['fortbildung-kosten']) : null,
    relocationEur: answers['umzug'] === 'Ja' ? amountOf(answers['umzug-kosten']) : null,
    wageReplacementEur: answers['lohnersatz'] === 'Ja' ? amountOf(answers['lohnersatz-betrag']) : null,
    severance: answers['abfindung'] === 'Ja',
    secondHousehold: answers['dhf'] === 'Ja',
  }
}

/** A whole-euro interview amount; „später“ and anything else is not printed. */
function amountOf(answer: string | undefined): number | null {
  return answer !== undefined && /^\d+$/.test(answer) && Number(answer) > 0 ? Number(answer) : null
}

/** The kind of each field that holds a value in the forms. A kind the year's field set names but the app does not know is a broken field set. */
function kindsOf(fieldSet: FieldSet, forms: readonly LiveForm[]): Record<string, FieldKind> {
  const held = new Set(forms.flatMap((form) => form.instances.flatMap((copy) => Object.keys(copy.values))))
  const kinds: Record<string, FieldKind> = {}
  for (const field of fieldSet.felder) {
    if (!held.has(field.id)) continue
    if (!isFieldKind(field.art)) throw new Error(`Field ${field.id} of ${fieldSet.jahr} has the unknown kind "${field.art}".`)
    kinds[field.id] = field.art
  }
  return kinds
}
