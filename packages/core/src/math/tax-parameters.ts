import {
  isSupportedIncomeTaxYear,
  soliExemptionLimits,
  TAX_YEARS,
  type IncomeTaxYear,
  type SoliExemptionLimits,
  type TariffCoefficients,
  type WageTaxYear,
} from './tarif'

/** § 6 Abs. 1 Nr. 4 Satz 2 Nr. 1 EStG. Battery deduction by acquisition year, in cents. */
export const CAR_BATTERY_DEDUCTION = {
  baseYear: 2013, perKwhCents: 50_000, annualKwhDecreaseCents: 5_000,
  capCents: 1_000_000, annualCapDecreaseCents: 50_000,
} as const

/** § 6 Abs. 1 Nr. 4 Satz 2 Nr. 3, § 52 Abs. 12 Satz 5, 6 EStG. Acquisition date governs the cap. */
export function electricCarCapCents(acquired: string): number {
  if (acquired <= '2023-12-31') return 6_000_000
  if (acquired <= '2025-06-30') return 7_000_000
  return 10_000_000
}

/** § 9 Abs. 1 Satz 3 Nr. 4 EStG: Entfernungspauschale je Arbeitstag. */
export interface CommuteParameters {
  readonly firstKmThreshold: number
  readonly rateFirstEur: number
  readonly rateAdditionalEur: number
  /** Höchstbetrag ohne PKW nach § 9 Abs. 1 Satz 3 Nr. 4 Satz 2 EStG (4.500 €). */
  readonly maxWithoutCarEur: number
}

/** § 4 Abs. 5 Satz 1 Nr. 6b EStG / § 9 Abs. 5 EStG: Homeoffice-Tagespauschale. */
export interface HomeOfficeParameters {
  readonly dailyRateEur: number
  readonly maxDays: number
  readonly maxAnnualEur: number
}

/** Gesetzliche Pauschbeträge je Steuerjahr. */
export interface LumpSumParameters {
  /** § 9a Satz 1 Nr. 1 Buchst. a EStG: Arbeitnehmer-Pauschbetrag (Werbungskosten). */
  readonly employee: number
  /** § 10c EStG: Sonderausgaben-Pauschbetrag für Einzelveranlagung. */
  readonly specialExpensesSingle: number
  /** § 10c EStG: Sonderausgaben-Pauschbetrag für Zusammenveranlagung. */
  readonly specialExpensesJoint: number
  /** § 20 Abs. 9 EStG: Sparer-Pauschbetrag (Kapitalerträge) für Einzelveranlagung. */
  readonly saverSingle: number
  /** § 20 Abs. 9 EStG: Sparer-Pauschbetrag (Kapitalerträge) für Zusammenveranlagung. */
  readonly saverJoint: number
  /** § 9a Satz 1 Nr. 3 EStG: Werbungskosten-Pauschbetrag for pensions (Einnahmen im Sinne des § 22 Nr. 1, 1a, 5). */
  readonly pension: number
}

/** Kinderbezogene Beträge und Freibeträge je Steuerjahr (§ 32 Abs. 6 & § 66 EStG). */
export interface ChildrenParameters {
  /** Gesetzlicher monatlicher Anspruch auf Kindergeld je Kind. */
  readonly monthlyBenefitEur: number
  /** Jahresanspruch auf Kindergeld je Kind (`monthlyBenefitEur * 12`). */
  readonly annualBenefitEur: number
  /** § 32 Abs. 6 EStG: Kinderfreibetrag (ohne BEA) für beide Elternteile. */
  readonly childAllowanceOnlyEur: number
  /** § 32 Abs. 6 EStG: Freibetrag für Betreuung, Erziehung oder Ausbildung (BEA). */
  readonly beaAllowanceEur: number
  /** § 32 Abs. 6 EStG: Gesamter Freibetrag (Kinderfreibetrag + BEA) für beide Elternteile. */
  readonly childAllowanceTotalEur: number
  /** § 24b EStG: Entlastungsbetrag für Alleinerziehende. */
  readonly singleParentReliefEur: number
  /** § 24b Abs. 2 Satz 2 EStG: Erhöhung des Entlastungsbetrags je weiterem Kind. */
  readonly singleParentAdditionalChildEur: number
}

/** § 149 Abs. 2 AO / § 152 AO / § 169 AO: Gesetzliche Abgabefristen und Verspätungszuschläge. */
export interface DeadlineParameters {
  /** Gesetzliche Abgabefrist für die Pflichtveranlagung (§ 149 Abs. 2 AO). */
  readonly standardFilingDeadline: string
  /** Gesetzliche Festsetzungsverjährung für die Antragsveranlagung (§ 169 Abs. 2 Satz 1 Nr. 2 AO: 4 Jahre). */
  readonly voluntaryFilingDeadline: string
  /** Vorwarnschwelle in Tagen. */
  readonly warningThresholdDays: number
  /** § 152 Abs. 5 Satz 2 AO: Mindest-Verspätungszuschlag (25 € pro Monat). */
  readonly lateFilingMinEur: number
  /** § 152 Abs. 5 Satz 1 AO: Monatlicher Verspätungszuschlag in Prozent (0,25 %). */
  readonly lateFilingPercentPerMonth: number
}

/** § 32d EStG: Parameter für die Besteuerung von Kapitalerträgen. */
export interface CapitalParameters {
  /** § 32d Abs. 1 EStG: Abgeltungsteuersatz (25 %). */
  readonly flatRateTaxRate: number
  /** § 32d Abs. 1 Satz 4 EStG: Kirchensteuer-Abzugsfaktor (0,25). */
  readonly churchTaxReductionShare: number
}

/** § 10 Abs. 1 Nr. 3 & Abs. 4 EStG: Vorsorgeaufwendungen. */
export interface ProvisionParameters {
  /** § 10 Abs. 1 Nr. 3 Satz 2 EStG: Gesetzliche Kürzung bei Krankengeldanspruch (4 %). */
  readonly sickPayReductionRate: number
  /** § 10 Abs. 4 EStG: Höchstbetrag sonstige Vorsorgeaufwendungen (Selbstzahler/Grenzgänger: 2.800 €). */
  readonly maxOtherProvisionSingleEur: number
  /** § 10 Abs. 4 EStG: Höchstbetrag sonstige Vorsorgeaufwendungen (Arbeitnehmer mit AG-Anteil: 1.900 €). */
  readonly maxOtherProvisionEmployeeEur: number
  /** § 10 Abs. 3 Satz 1 EStG: Höchstbetrag der Altersvorsorgeaufwendungen je Person (Höchstbeitrag knappschaftliche RV). */
  readonly maxPensionProvisionEur: number
  /** § 10 Abs. 3 Satz 4 und 6 EStG: abziehbarer Anteil der Altersvorsorgeaufwendungen (2022: 94 %, ab 2023: 100 %). */
  readonly pensionDeductibleShare: number
  /**
   * Estimate band, not a legal value: the share of an employee's social security total (LStB Zeilen 23,
   * 25, 26, 27) that is deductible when the lines are not known one by one. RV fully (§ 10 Abs. 1 Nr. 2
   * Buchst. a), KV less 4 % for Krankengeld (§ 10 Abs. 1 Nr. 3 Satz 4), PV fully, AV absorbed by the
   * Höchstbetrag (§ 10 Abs. 4): 91–93 % depending on Zusatzbeitrag and Kinderlosenzuschlag. The band is
   * the same for every year; whether it holds for the contribution rates of each year is to verify.
   */
  readonly socialSecurityDeductibleShare: ShareBand
  /**
   * Estimate band, not a legal value: the share of the gross pension a statutorily insured pensioner pays
   * for health and care insurance (KVdR, § 249a SGB V, § 59 SGB XI): half of 14,6 % plus half the average
   * Zusatzbeitrag, and the full care rate — roughly 11 to 13 %, all deductible (§ 10 Abs. 1 Nr. 3 EStG,
   * no Krankengeld). The same band for every year; to verify against each year's rates.
   */
  readonly statutoryPensionerHealthShare: ShareBand
}

/** A band of shares (0–1) an estimate spans; the same shape as `Range` of `common/range`, which math/ cannot import. */
export interface ShareBand {
  readonly from: number
  readonly to: number
}

/** § 35a EStG: Steuerermäßigung für haushaltsnahe Beschäftigungsverhältnisse, Dienstleistungen und Handwerkerleistungen. */
export interface HouseholdServicesParameters {
  /** § 35a Abs. 1 EStG: Geringfügige Beschäftigung (20 %, max. 510 €). */
  readonly minijobRate: number
  readonly minijobMaxEur: number
  /** § 35a Abs. 2 EStG: Haushaltsnahe Dienstleistungen & Pflege (20 %, max. 4.000 €). */
  readonly servicesRate: number
  readonly servicesMaxEur: number
  /** § 35a Abs. 3 EStG: Handwerkerleistungen (20 %, max. 1.200 €). */
  readonly craftsmenRate: number
  readonly craftsmenMaxEur: number
}

/** § 33 Abs. 3 EStG (stufenweise nach BFH VI R 75/14): Zumutbare Belastung. */
export interface ReasonableBurdenParameters {
  readonly tier1MaxGdeEur: number
  readonly tier2MaxGdeEur: number
  readonly rates: {
    readonly singleNoChildren: readonly [number, number, number]
    readonly jointNoChildren: readonly [number, number, number]
    readonly oneOrTwoChildren: readonly [number, number, number]
    readonly threeOrMoreChildren: readonly [number, number, number]
  }
}

/**
 * Employee contributions to the Swiss social insurances, withheld from the AHV wage (Lohnausweis Ziffer 9).
 * Used for a cross-border commuter's plausibility hint only (`ahvContributionFit`), never for a tax figure.
 */
export interface SwissSocialSecurityParameters {
  /**
   * AHV 4,35 % + IV 0,7 % + EO 0,25 % = 5,3 % (employee half). Source: BSV/Informationsstelle AHV/IV,
   * Merkblatt 2.01 „Beiträge an die AHV, IV und EO“, Stand 1.1.2024 and 1.1.2025 (Art. 5 AHVG, Art. 3 IVG,
   * Art. 27 EOG with the rates of Art. 36 EOV); unchanged since the EO rate of 0,5 % from 2021.
   */
  readonly ahvIvEoEmployeeRate: number
  /** ALV 1,1 % (employee half of 2,2 %), Art. 3 AVIG with Art. 3 AVIV; Merkblatt 2.08 „Beiträge an die ALV“ 2024/2025. */
  readonly alvEmployeeRate: number
  /** Highest insured wage of the ALV per year, 148.200 CHF since 2016 (Art. 3 Abs. 1 AVIG, Art. 22 Abs. 1 UVV). */
  readonly alvMaxWageChf: number
  /** Solidarity contribution of 0,5 % on the wage above the ALV maximum, abolished from 1.1.2023 (Art. 3 Abs. 2 AVIG a. F.). */
  readonly alvSolidarityRate: number
}

/**
 * Vollständiges, typisiertes Parameterset aller steuerlichen Kennzahlen, Tarife
 * und Freibeträge für ein bestimmtes Veranlagungsjahr.
 *
 * Folgt dem Temporal Parameter Registry Pattern: Formeln im Rechenkern bleiben stabil,
 * während alle zeitabhängigen Beträge an das jeweilige Steuerjahr gebunden sind.
 */
export interface TaxYearParameters {
  readonly year: IncomeTaxYear
  /** § 32a Abs. 1 Satz 2 EStG: Grundfreibetrag. */
  readonly basicAllowance: number
  /** § 32a EStG: Koeffizienten für die 5 Einkommensteuer-Tarifzonen. */
  readonly tariff: TariffCoefficients
  /** § 3 Abs. 3 SolZG: Freigrenzen für den Solidaritätszuschlag. */
  readonly soliLimits: SoliExemptionLimits
  /** Gesetzliche Pauschbeträge. */
  readonly lumpSums: LumpSumParameters
  /** Entfernungspauschale für den Arbeitsweg. */
  readonly commute: CommuteParameters
  /** Homeoffice-Pauschale. */
  readonly homeOffice: HomeOfficeParameters
  /** Kinder- und Familienleistungen. */
  readonly children: ChildrenParameters
  /** Gesetzliche Fristen und Verspätungszuschläge nach AO. */
  readonly deadlines: DeadlineParameters
  /** Abgeltungsteuer und Kapitalertragsparameter. */
  readonly capital: CapitalParameters
  /** Vorsorgeaufwendungen (§ 10 EStG). */
  readonly provision: ProvisionParameters
  /** § 10 Abs. 4 EStG: Höchstbetrag für sonstige Vorsorgeaufwendungen (Selbstzahler / Grenzgänger: 2.800 €). */
  readonly maxOtherProvisionEur: number
  /** § 35a EStG: Haushaltsnahe Aufwendungen und Handwerkerleistungen. */
  readonly householdServices: HouseholdServicesParameters
  /** § 33 Abs. 3 EStG: Zumutbare Belastung (BFH VI R 75/14). */
  readonly reasonableBurden: ReasonableBurdenParameters
  /** Swiss employee social contributions of the year (cross-border commuters, Lohnausweis Ziffer 9). */
  readonly swissSocialSecurity: SwissSocialSecurityParameters
}

/**
 * § 32 Abs. 6 Satz 1 EStG: Freibetrag für den Betreuungs- und Erziehungs- oder Ausbildungsbedarf, 1.464 €
 * per parent, 2.928 € for both (current text on gesetze-im-internet.de). The same for every year of the
 * registry; the year it took this value and the amending law are to verify, so no earlier step is modelled.
 */
export const CHILD_BEA_ALLOWANCE_STEPS: YearSteps<number> = [{ from: Number.NEGATIVE_INFINITY, value: 2928 }]

/**
 * A year outside the tax parameters: the amounts of that year are not in the registry, so a rule that
 * needs them has no figure. Callers show it as open.
 */
export interface UnsupportedTaxYear {
  readonly kind: 'unsupported-year'
  readonly year: number
}

/**
 * § 35a Abs. 1–3 EStG: 20 % of the costs, at most 510 € (Minijob), 4.000 € (services and care) and
 * 1.200 € (craftsmen), as in the current text. One step for the registry years 2022–2026; the law that
 * set it last is to verify, so the rule gives no figure for a year outside the registry.
 */
export const HOUSEHOLD_SERVICES_STEPS: YearSteps<HouseholdServicesParameters> = [
  {
    from: Number.NEGATIVE_INFINITY,
    value: { minijobRate: 0.2, minijobMaxEur: 510, servicesRate: 0.2, servicesMaxEur: 4000, craftsmenRate: 0.2, craftsmenMaxEur: 1200 },
  },
]

/**
 * § 33 Abs. 3 EStG: zumutbare Belastung by Gesamtbetrag der Einkünfte (up to 15.340 €, up to 51.130 €,
 * above), computed tier by tier (BFH 19.1.2017, VI R 75/14). One step for the registry years; the law
 * that set it last is to verify, so the rule gives no figure for a year outside the registry.
 */
export const REASONABLE_BURDEN_STEPS: YearSteps<ReasonableBurdenParameters> = [
  {
    from: Number.NEGATIVE_INFINITY,
    value: {
      tier1MaxGdeEur: 15340,
      tier2MaxGdeEur: 51130,
      rates: {
        singleNoChildren: [0.05, 0.06, 0.07],
        jointNoChildren: [0.04, 0.05, 0.06],
        oneOrTwoChildren: [0.02, 0.03, 0.04],
        threeOrMoreChildren: [0.01, 0.01, 0.02],
      },
    },
  },
]

/**
 * § 66 Abs. 1 EStG (Kindergeld), § 32 Abs. 6 Satz 1 EStG (Kinderfreibetrag of both parents) and § 24b Abs. 2
 * Satz 1 EStG (Entlastungsbetrag) per year. 2026 checked against the current texts on gesetze-im-internet.de:
 * 259 € a month, 2 × 3.414 € = 6.828 €, 4.260 € (plus 240 € for each further child, § 24b Abs. 2 Satz 2).
 * The amending laws of each year and their BGBl references: source to verify.
 */
const CHILDREN_BY_YEAR: Readonly<Record<IncomeTaxYear, { monthly: number; childAllowanceOnly: number; singleParentRelief: number }>> = {
  2022: { monthly: 219, childAllowanceOnly: 5620, singleParentRelief: 4008 },
  2023: { monthly: 250, childAllowanceOnly: 6024, singleParentRelief: 4260 },
  2024: { monthly: 250, childAllowanceOnly: 6612, singleParentRelief: 4260 },
  2025: { monthly: 255, childAllowanceOnly: 6672, singleParentRelief: 4260 },
  2026: { monthly: 259, childAllowanceOnly: 6828, singleParentRelief: 4260 },
}

/** § 10 Abs. 3 Satz 1 EStG: the highest contribution to the knappschaftliche Rentenversicherung of the year. */
const MAX_PENSION_PROVISION_BY_YEAR: Readonly<Record<IncomeTaxYear, number>> = {
  2022: 25639,
  2023: 26528,
  2024: 27566,
  2025: 29344,
  2026: 30826,
}

const FILING_DEADLINES_BY_YEAR: Readonly<Record<IncomeTaxYear, string>> = {
  2022: '2023-10-02',
  2023: '2024-09-02',
  2024: '2025-07-31',
  2025: '2026-07-31',
  // 31.07.2027 is a Saturday: § 108 Abs. 3 AO moves the deadline to Monday 02.08.2027 (#450 Teil 6).
  2026: '2027-08-02',
}

const VOLUNTARY_FILING_DEADLINES_BY_YEAR: Readonly<Record<IncomeTaxYear, string>> = {
  2022: '2026-12-31',
  2023: '2027-12-31',
  // 31.12.2028 is a Sunday and 01.01.2029 a holiday: the Festsetzungsfrist ends on 02.01.2029
  // (§ 108 Abs. 3 AO, BFH 20.01.2016 – VI R 14/15).
  2024: '2029-01-02',
  2025: '2029-12-31',
  2026: '2030-12-31',
}

function buildParametersForYear(year: IncomeTaxYear): TaxYearParameters {
  const tariff = TAX_YEARS[year]
  const soli = soliExemptionLimits(year)
  const childData = CHILDREN_BY_YEAR[year]
  const bea = valueForYear(CHILD_BEA_ALLOWANCE_STEPS, year)

  const commute: CommuteParameters =
    year >= 2026
      ? { firstKmThreshold: 0, rateFirstEur: 0.38, rateAdditionalEur: 0.38, maxWithoutCarEur: 4500 }
      : { firstKmThreshold: 20, rateFirstEur: 0.3, rateAdditionalEur: 0.38, maxWithoutCarEur: 4500 }

  // Current texts on gesetze-im-internet.de (checked for the values from 2023): § 9a Satz 1 Nr. 1 Buchst. a
  // EStG 1.230 €, § 20 Abs. 9 Satz 1/2 EStG 1.000 € / 2.000 €, § 10 Abs. 3 Satz 6 EStG 100 % from 2023,
  // § 4 Abs. 5 Satz 1 Nr. 6c EStG 6 € a day up to 1.260 € (Art. 1 G v. 16.12.2022, BGBl. I S. 2294; § 52
  // Abs. 6 Satz 13 EStG). The 2022 values and the amending laws of the others: source to verify.
  return {
    year,
    basicAllowance: tariff.basicAllowance,
    tariff,
    soliLimits: soli,
    lumpSums: {
      employee: year === 2022 ? 1200 : 1230,
      specialExpensesSingle: 36,
      specialExpensesJoint: 72,
      saverSingle: year === 2022 ? 801 : 1000,
      saverJoint: year === 2022 ? 1602 : 2000,
      pension: 102,
    },
    commute,
    homeOffice:
      year === 2022
        ? { dailyRateEur: 5, maxDays: 120, maxAnnualEur: 600 }
        : { dailyRateEur: 6, maxDays: 210, maxAnnualEur: 1260 },
    children: {
      monthlyBenefitEur: childData.monthly,
      annualBenefitEur: childData.monthly * 12,
      childAllowanceOnlyEur: childData.childAllowanceOnly,
      beaAllowanceEur: bea,
      childAllowanceTotalEur: childData.childAllowanceOnly + bea,
      singleParentReliefEur: childData.singleParentRelief,
      singleParentAdditionalChildEur: 240,
    },
    deadlines: {
      standardFilingDeadline: FILING_DEADLINES_BY_YEAR[year],
      voluntaryFilingDeadline: VOLUNTARY_FILING_DEADLINES_BY_YEAR[year],
      warningThresholdDays: 60,
      lateFilingMinEur: 25,
      lateFilingPercentPerMonth: 0.25,
    },
    capital: {
      flatRateTaxRate: 0.25,
      churchTaxReductionShare: 0.25,
    },
    provision: {
      sickPayReductionRate: 0.04,
      maxOtherProvisionSingleEur: 2800,
      maxOtherProvisionEmployeeEur: 1900,
      maxPensionProvisionEur: MAX_PENSION_PROVISION_BY_YEAR[year],
      pensionDeductibleShare: year === 2022 ? 0.94 : 1,
      socialSecurityDeductibleShare: { from: 0.91, to: 0.93 },
      statutoryPensionerHealthShare: { from: 0.11, to: 0.13 },
    },
    maxOtherProvisionEur: 2800,
    householdServices: valueForYear(HOUSEHOLD_SERVICES_STEPS, year),
    reasonableBurden: valueForYear(REASONABLE_BURDEN_STEPS, year),
    swissSocialSecurity: {
      ahvIvEoEmployeeRate: 0.053,
      alvEmployeeRate: 0.011,
      alvMaxWageChf: 148200,
      alvSolidarityRate: year === 2022 ? 0.005 : 0,
    },
  }
}

const TAX_YEAR_REGISTRY: Readonly<Record<IncomeTaxYear, TaxYearParameters>> = {
  2022: buildParametersForYear(2022),
  2023: buildParametersForYear(2023),
  2024: buildParametersForYear(2024),
  2025: buildParametersForYear(2025),
  2026: buildParametersForYear(2026),
}

/**
 * Liefert die gesetzeskonformen Freibeträge, Pauschbeträge und Tarife für das angegebene Steuerjahr.
 *
 * @throws {RangeError} Wenn für das angegebene Jahr noch kein Parametersatz hinterlegt ist.
 */
export function getTaxYearParameters(year: number): TaxYearParameters {
  if (!isSupportedIncomeTaxYear(year)) {
    throw new RangeError(`Unsupported tax year: ${year}`)
  }
  return TAX_YEAR_REGISTRY[year]
}

/**
 * Alias für `getTaxYearParameters`.
 */
export const taxParameters = getTaxYearParameters

// ---------------------------------------------------------------------------------------------
// Rules that change with the year (ADR-0102)
//
// Every year in which a rule changes is named here, so no rule elsewhere compares a year with a
// bare literal (enforced by `architecture.test.ts`). Many of these rules reach beyond the income-tax
// years of `TAX_YEAR_REGISTRY` (business rules run to 2032), so they are kept as steps, not per year.
// ---------------------------------------------------------------------------------------------

/** One step of a value that changes with the year: it holds from `from` until the next step begins. */
export interface YearStep<T> {
  readonly from: number
  readonly value: T
}

/** Steps of one value, at least one; the first covers every year before the first change. */
export type YearSteps<T> = readonly [YearStep<T>, ...YearStep<T>[]]

/** The first step covers every year before the first change. */
const ALWAYS = Number.NEGATIVE_INFINITY

/** The value of the step that covers `year`. Steps run in ascending order of `from`. */
export function valueForYear<T>(steps: YearSteps<T>, year: number): T {
  let value = steps[0].value
  for (const step of steps) if (year >= step.from) value = step.value
  return value
}

/** The first year in which each new rule applies. */
/** Anlage V, line 33 uses a combined 1/2 code from this form year onwards. */
export const FIRST_COMBINED_RENTAL_AFA_YEAR = 2023

export const RULE_CHANGE_YEARS = {
  /** JStG 2022: the Arbeitszimmer as a 1.260 € Jahrespauschale; outside the centre of work only the Tagespauschale (§ 4 Abs. 5 Satz 1 Nr. 6b EStG). */
  homeOfficeReform: 2023,
  /** § 12 Abs. 3 UStG: 0 % for photovoltaic supplies, Kz 87 of the Voranmeldung. */
  vatZeroRatePhotovoltaic: 2023,
  /** Wachstumschancengesetz: § 34a Abs. 2 Satz 3 EStG, withdrawals pay the Thesaurierungssteuer first; the Gewerbesteuer is added back. */
  retainedProfitReform: 2024,
  /** § 19 Abs. 1 UStG (JStG 2024): 25.000 € / 100.000 €, the rule ends with the supply that crosses the running year's limit. */
  smallBusinessReform: 2025,
  /** Besonderes Kirchgeld from the step table valid from 2025. */
  kirchgeldTable2025: 2025,
  /** § 9 Nr. 1 Satz 1 GewStG (JStG 2024): the Grundsteuer booked in the year replaces 1,2 % of the Einheitswert. */
  tradeTaxLandDeductionByLandTax: 2025,
  /** JStG 2024: Kinderbetreuungskosten at 80 %, at most 4.800 € per child (§ 10 Abs. 1 Nr. 5 EStG). */
  childcareEightyPercent: 2025,
  /** BEG IV: Buchungsbelege are kept 8 years; applies to every Beleg whose old period had not run out by the end of the year before (Art. 97 § 19a EGAO). */
  bookingVoucherEightYears: 2025,
} as const

export type RuleChange = keyof typeof RULE_CHANGE_YEARS

/** Whether the rule named by `change` applies in `year`. */
export function appliesFrom(change: RuleChange, year: number): boolean {
  return year >= RULE_CHANGE_YEARS[change]
}

/** § 10 Abs. 1 Nr. 5 EStG: share of Kinderbetreuungskosten and cap per child. */
export const CHILDCARE_DEDUCTION_STEPS: YearSteps<{ readonly numerator: number; readonly denominator: number; readonly capEur: number }> = [
  { from: ALWAYS, value: { numerator: 2, denominator: 3, capEur: 4000 } },
  { from: RULE_CHANGE_YEARS.childcareEightyPercent, value: { numerator: 4, denominator: 5, capEur: 4800 } },
]

/**
 * § 4 Abs. 5 Satz 1 Nr. 6b EStG: the häusliches Arbeitszimmer. Until 2022 the costs, without another
 * workplace capped at 1.250 €; from 2023 at the centre of all work the costs or the Jahrespauschale of
 * 1.260 € (Art. 1 of the Gesetz vom 16.12.2022, BGBl. I S. 2294; § 52 Abs. 6 Satz 13 EStG).
 */
export const STUDY_DEDUCTION_STEPS: YearSteps<{ readonly lumpSumEur: number | null; readonly noOtherWorkplaceCapEur: number | null }> = [
  { from: ALWAYS, value: { lumpSumEur: null, noOtherWorkplaceCapEur: 1250 } },
  { from: RULE_CHANGE_YEARS.homeOfficeReform, value: { lumpSumEur: 1260, noOtherWorkplaceCapEur: null } },
]

/** § 39a EStG: the amounts of the Lohnsteuer-Ermäßigungsverfahren that are not in the year registry. */
export interface WageTaxAllowanceParameters {
  /** § 39a Abs. 2 Satz 4 EStG: Antragsgrenze for Nr. 1 to 3, 8 and 9 — the application is inadmissible up to it. */
  readonly applicationLimitEur: number
  /** § 39a Abs. 2 Satz 2 and 3 EStG: the application runs from 1 November of the year before to 30 November (month, day). */
  readonly windowStart: { readonly month: number; readonly day: number }
  readonly windowEnd: { readonly month: number; readonly day: number }
  /** § 39a Abs. 1 Satz 3 EStG: the Freibetrag (without Nr. 4) holds for at most this many calendar years. */
  readonly validityYears: number
  /** § 39a Abs. 1 Satz 1 Nr. 5 Buchst. c EStG: the Steuerermäßigung of § 35a counts four times. */
  readonly taxReductionFactor: number
}

/**
 * § 39a EStG as in the current text on gesetze-im-internet.de (checked 2026-12-02): 600 € (Abs. 2 Satz 4),
 * 1 November to 30 November (Abs. 2 Satz 2, 3), two years (Abs. 1 Satz 3), four times § 35a (Abs. 1 Satz 1
 * Nr. 5 Buchst. c). One step for the registry years; the law that set the 600 € last is to verify.
 */
export const WAGE_TAX_ALLOWANCE_STEPS: YearSteps<WageTaxAllowanceParameters> = [
  {
    from: ALWAYS,
    value: {
      applicationLimitEur: 600,
      windowStart: { month: 11, day: 1 },
      windowEnd: { month: 11, day: 30 },
      validityYears: 2,
      taxReductionFactor: 4,
    },
  },
]

/** § 33b Abs. 3 to 4 EStG: Pauschbeträge for Menschen mit Behinderungen and Hinterbliebene. */
export interface DisabilityLumpSumParameters {
  /** § 33b Abs. 3 Satz 2 EStG: by Grad der Behinderung (at least the key), ascending. */
  readonly byDegree: readonly { readonly degree: number; readonly amountEur: number }[]
  /** § 33b Abs. 3 Satz 3 EStG: hilflos, blind or taubblind, instead of the amount by degree. */
  readonly helplessEur: number
  /** § 33b Abs. 4 EStG: Hinterbliebenen-Pauschbetrag. */
  readonly survivorsEur: number
}

/**
 * § 33b Abs. 3 and 4 EStG as in the current text on gesetze-im-internet.de (checked 2026-12-02), in force
 * since VZ 2021 (Behinderten-Pauschbetragsgesetz; BGBl. reference: source to verify). One step for the
 * registry years 2022–2026.
 */
export const DISABILITY_LUMP_SUM_STEPS: YearSteps<DisabilityLumpSumParameters> = [
  {
    from: ALWAYS,
    value: {
      byDegree: [
        { degree: 20, amountEur: 384 },
        { degree: 30, amountEur: 620 },
        { degree: 40, amountEur: 860 },
        { degree: 50, amountEur: 1140 },
        { degree: 60, amountEur: 1440 },
        { degree: 70, amountEur: 1780 },
        { degree: 80, amountEur: 2120 },
        { degree: 90, amountEur: 2460 },
        { degree: 100, amountEur: 2840 },
      ],
      helplessEur: 7400,
      survivorsEur: 370,
    },
  },
]

/** § 23 Abs. 3 Satz 5 EStG: Freigrenze for private sales. */
export const PRIVATE_SALES_EXEMPTION_STEPS: YearSteps<number> = [
  { from: ALWAYS, value: 600 },
  { from: 2024, value: 1000 },
]

/** § 7 Abs. 4 Satz 1 EStG: AfA rate in percent by the year a residential building was completed. */
export const RESIDENTIAL_DEPRECIATION_STEPS: YearSteps<number> = [
  { from: ALWAYS, value: 2.5 },
  { from: 1925, value: 2 },
  { from: 2023, value: 3 },
]

/** § 22 Nr. 1 Satz 3 Buchst. a Doppelbuchst. aa EStG: Besteuerungsanteil in percent by the year the pension began; null after the table ends. */
export const PENSION_TAXABLE_SHARE_STEPS: YearSteps<number | null> = [
  { from: ALWAYS, value: 50 },
  ...Object.entries({
    2006: 52, 2007: 54, 2008: 56, 2009: 58, 2010: 60,
    2011: 62, 2012: 64, 2013: 66, 2014: 68, 2015: 70,
    2016: 72, 2017: 74, 2018: 76, 2019: 78, 2020: 80,
    2021: 81, 2022: 82,
    2023: 82.5, 2024: 83, 2025: 83.5, 2026: 84, 2027: 84.5, 2028: 85, 2029: 85.5, 2030: 86,
    2031: 86.5, 2032: 87, 2033: 87.5, 2034: 88, 2035: 88.5, 2036: 89, 2037: 89.5, 2038: 90,
    2039: 90.5, 2040: 91, 2041: 91.5, 2042: 92, 2043: 92.5, 2044: 93, 2045: 93.5, 2046: 94,
    2047: 94.5, 2048: 95, 2049: 95.5, 2050: 96, 2051: 96.5, 2052: 97, 2053: 97.5, 2054: 98,
    2055: 98.5, 2056: 99, 2057: 99.5, 2058: 100,
  }).map(([from, value]) => ({ from: Number(from), value })),
  { from: 2059, value: null },
]

/** § 16 Abs. 4 Satz 2 GewStG: minimum Hebesatz in percent; 280 % from EZ 2027 (§ 36 Abs. 5b GewStG). */
export const TRADE_TAX_MINIMUM_MULTIPLIER_STEPS: YearSteps<number> = [
  { from: ALWAYS, value: 200 },
  { from: 2027, value: 280 },
]

/** § 4 Abs. 5 Satz 1 Nr. 1 EStG: limit for business gifts per recipient (Wachstumschancengesetz from 2024). */
export const GIFT_LIMIT_STEPS: YearSteps<number> = [
  { from: ALWAYS, value: 35 },
  { from: 2024, value: 50 },
]

/** § 18 Abs. 2 Satz 2, 3 and Abs. 2a UStG: limits for monthly filing and for exemption from the Voranmeldung. */
export const VAT_PERIOD_LIMIT_STEPS: YearSteps<{ readonly monthlyAboveEur: number; readonly exemptUpToEur: number }> = [
  { from: ALWAYS, value: { monthlyAboveEur: 7_500, exemptUpToEur: 1_000 } },
  { from: 2025, value: { monthlyAboveEur: 9_000, exemptUpToEur: 2_000 } },
]

/**
 * § 37 Abs. 5 EStG: income tax prepayments are set only from 400 € in the calendar year and 100 € per due
 * date; set prepayments are raised only by at least 100 € per due date.
 */
export const PREPAYMENT_MINIMUM_STEPS: YearSteps<{ readonly perYearEur: number; readonly perDateEur: number }> = [
  { from: ALWAYS, value: { perYearEur: 400, perDateEur: 100 } },
]

/** § 20 Satz 1 Nr. 1 UStG: prior-year turnover limit for Ist-Versteuerung (Wachstumschancengesetz from 2024). */
export const CASH_ACCOUNTING_LIMIT_STEPS: YearSteps<number> = [
  { from: ALWAYS, value: 600_000 },
  { from: 2024, value: 800_000 },
]

/** The years the Umsatzsteuer-Jahreserklärung covers. */
export const VAT_ANNUAL_RETURN_YEARS = { first: 2022, last: 2026 } as const

export function isVatAnnualReturnYear(year: number): boolean {
  return year >= VAT_ANNUAL_RETURN_YEARS.first && year <= VAT_ANNUAL_RETURN_YEARS.last
}

/** § 10d Abs. 1 EStG: Verlustrücktrag cap per person, by loss year (§ 52 Abs. 18b Satz 2 EStG for 2022 and 2023). */
export const LOSS_CARRY_BACK_CAP_STEPS: YearSteps<number> = [
  { from: ALWAYS, value: 10_000_000 },
  { from: 2024, value: 1_000_000 },
]

/** § 10d Abs. 2 EStG: share of the Verlustvortrag above the base; 70 % for VZ 2024–2027 (§ 52 Abs. 18b Satz 3 EStG). */
export const LOSS_CARRY_FORWARD_RATE_STEPS: YearSteps<number> = [
  { from: ALWAYS, value: 0.6 },
  { from: 2024, value: 0.7 },
  { from: 2028, value: 0.6 },
]

/**
 * § 8 Abs. 1a SGB IV: Minijob limit in € per month. The key is the year plus the month as a fraction
 * (`year + (month - 1) / 12`), since the limit rose to 520 € in October 2022.
 */
export const MINIJOB_LIMIT_STEPS: YearSteps<number> = [
  { from: ALWAYS, value: 450 },
  { from: 2022 + 9 / 12, value: 520 },
  { from: 2024, value: 538 },
  { from: 2025, value: 556 },
  { from: 2026, value: 603 },
]

/** § 34a Abs. 1 Satz 1 EStG: Thesaurierungssteuersatz (28,25 % until 2027, then down to 25 % from 2032). */
export const RETAINED_PROFIT_RATE_STEPS: YearSteps<number> = [
  { from: ALWAYS, value: 0.2825 },
  { from: 2028, value: 0.27 },
  { from: 2030, value: 0.26 },
  { from: 2032, value: 0.25 },
]

/** The tax years the Eule talks about today: a bare number among them in a chat message is a year, not an amount. */
export const CHAT_TAX_YEARS: readonly number[] = [2024, 2025, 2026]

/** Years with a checked AcroForm template. Tested against the renderer's actual form sets. */
export const PRINTABLE_YEARS: readonly number[] = [2024, 2025]

// ---------------------------------------------------------------------------------------------
// Social insurance: the employee's contributions for the net wage of the tax class calculator (#651).
// ---------------------------------------------------------------------------------------------

export interface ContributionParameters {
  /** Beitragssatz allgemeine Rentenversicherung: 18,6 % (Beitragssatzverordnung of the year, § 158 SGB VI). */
  readonly pensionRate: number
  /** Arbeitslosenversicherung: 2,6 % (§ 341 Abs. 2 SGB III). */
  readonly unemploymentRate: number
  /** Allgemeiner Beitragssatz der Krankenversicherung: 14,6 % (§ 241 SGB V), split in half (§ 249 Abs. 1 SGB V). */
  readonly healthRate: number
  /** Employee share of the care insurance: half of 3,6 % (§ 55 Abs. 1 SGB XI as raised by ordinance for 2025). */
  readonly careEmployeeRate: number
  /** Employee share in Saxony, where the employer pays 0,5 points less (§ 58 Abs. 3 SGB XI). */
  readonly careEmployeeRateSaxony: number
  /** Beitragszuschlag für Kinderlose, paid by the employee alone (§ 55 Abs. 3 SGB XI). */
  readonly childlessSurcharge: number
  /** Abschlag per child from the second to the fifth (§ 55 Abs. 3 Satz 4 SGB XI). */
  readonly childDiscount: number
  /** Beitragsbemessungsgrenze of the pension and unemployment insurance a year (SV-Rechengrößenverordnung). */
  readonly pensionCeiling: number
  /** Beitragsbemessungsgrenze of the health and care insurance a year (SV-Rechengrößenverordnung). */
  readonly healthCeiling: number
}

/**
 * Per year. The rates of RV, AV and PV and both ceilings equal what the BMF's Programmablaufplan of the year uses for
 * the Vorsorgepauschale (MPARA: RVSATZAN 0,093, AVSATZAN 0,013, PVSATZAN 0,018 / 0,023, BBGRV, BBGKVPV);
 * social-contributions.test.ts reads them from the PAP pseudocode. The PAP's health rate is the reduced 14,0 %
 * (§ 243 SGB V) of the Vorsorgepauschale, not the contribution; the 14,6 % stand here from § 241 SGB V.
 */
export const CONTRIBUTION_PARAMETERS: Readonly<Record<WageTaxYear, ContributionParameters>> = {
  2025: {
    pensionRate: 0.186,
    unemploymentRate: 0.026,
    healthRate: 0.146,
    careEmployeeRate: 0.018,
    careEmployeeRateSaxony: 0.023,
    childlessSurcharge: 0.006,
    childDiscount: 0.0025,
    pensionCeiling: 96_600,
    healthCeiling: 66_150,
  },
  2026: {
    pensionRate: 0.186,
    unemploymentRate: 0.026,
    healthRate: 0.146,
    careEmployeeRate: 0.018,
    careEmployeeRateSaxony: 0.023,
    childlessSurcharge: 0.006,
    childDiscount: 0.0025,
    pensionCeiling: 101_400,
    healthCeiling: 69_750,
  },
}

/**
 * Durchschnittlicher Zusatzbeitragssatz (§ 242a SGB V) as the Bundesministerium für Gesundheit announced it:
 * 2,5 % for 2025, 2,9 % for 2026 (Bekanntmachung of 7 November 2025, BAnz AT 10.11.2025 B7). The default where the
 * health insurer's own rate is not known. (The BMF Lohnsteuerrechner's form defaults to 0,00 %; its reference values
 * in packages/tarif were fetched with this average.)
 */
export const AVERAGE_HEALTH_ADDITIONAL_RATE: Readonly<Record<WageTaxYear, number>> = { 2025: 2.5, 2026: 2.9 }

/**
 * Aktueller Rentenwert (§ 68 SGB VI) from 1 July of the year, as the Rentenwertbestimmungsverordnung of that year sets it;
 * it holds until 30 June of the next year. One value for East and West since 1 July 2023 (§ 255a SGB VI as amended by the
 * Rentenüberleitungs-Abschlussgesetz). 2026: RWBestV 2026 (BR-Drs. 243/26), +4,24 %.
 */
export const PENSION_VALUE_FROM_JULY: Readonly<Record<number, number>> = { 2023: 37.6, 2024: 39.32, 2025: 40.79, 2026: 42.52 }

/** Upper limit of the Übergangsbereich a month (§ 20 Abs. 2 SGB IV). */
export const TRANSITION_ZONE_UPPER_LIMIT = 2_000

/**
 * The thresholds of the insights across the years (ADR-0120). They are rules of the app, not of the law, kept
 * here so that no domain file types an amount in.
 */
export const HISTORY_INSIGHT_RULES = {
  /** A position is unusual when it is at least `multipleOfMedian` times the median of up to `earlierYears` earlier years with a value and `minExcessEur` above it. */
  unusualPosition: { multipleOfMedian: 2, minExcessEur: 1000, earlierYears: 3 },
  /** The what-if of the room under the cap for retirement provisions (§ 10 Abs. 3 EStG): this much more paid in. */
  pensionWhatIfEur: 1000,
} as const

/**
 * The fixed figures of the levers of a running year (ADR-0129). They are rules of the app, not of the law:
 * the preview shows an example with them.
 */
export const YEAR_END_LEVER_RULES = {
  /** The donation the preview prices as an example. */
  donationExampleEur: 100,
  /** How far below the Arbeitnehmer-Pauschbetrag the work expenses may be for the hint that little is missing. */
  lumpSumNearEur: 300,
} as const

/** § 10b Abs. 1 EStG and § 66 EStG in the 2022 version. */
export const DONATION_LIMITS = { incomeShare: 0.2, businessShare: 0.004 } as const
export const CHILD_BENEFIT_2022 = { year: 2022, bonus: 100, third: 225, fourthOrLater: 250 } as const
export const SWISS_RETURN_RULE = { from: 2026, minimumShare: 0.2 } as const

/** Dates of independently reviewed sources. Separate from the amounts checked by the CI matrix. */
export const ADVICE_PERIODS = {
  officeDailyArchiveYear: 2022,
  officeDailyFrom: 2023,
  employeeCurrentFrom: 2023,
  commuteSourcesFrom: 2025,
  uniformCommuteFrom: 2026,
  swissShareFrom: 2026,
} as const

/** Anlage N-Gre, Zeilen 25 und 78–83. Employee shares in basis points
 * (BSV Merkblatt 2.01, ALV ceiling per Art. 22 UVV, Art. 15a DBA Schweiz). */
export const SWISS_WAGE_RATES = {
  ahvIvBp: 505, eoBp: 25, alvBp: 110, alvLimitChf: 148200, maxWithholdingBp: 450,
} as const
