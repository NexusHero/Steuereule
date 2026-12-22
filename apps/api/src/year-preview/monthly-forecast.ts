import { asCents, businessTotal, convertRappen, projectHousehold, type AnnualFigure, type MonthlyPlan, type PlanningPerson } from '@steuereule/core'
import { exchangeRateFromRecord } from '../ch-salary-certificate/salary-certificate-data.js'
import { isShadowId } from '../common/person-ids.js'
import { jointPartnerOf } from '../common/read-audit.js'
import { rentalSurplus, type BusinessEstimateSource, type TaxEstimateStatus } from '../tax-estimate/tax-estimate.service.js'
import type { MonthlyForecastDto } from './dto/year-preview.dto.js'
import type { StandInTaxCaseReader } from './stand-in-tax-case.reader.js'
import type { YearDraftService } from './year-draft.service.js'

async function reference(reader: StandInTaxCaseReader, userId: string, year: number, person: 'A' | 'B') {
  const { wageTaxCertificate: de, salaryStatement: ch, pension, rentals } =
    await reader.read(userId, year, ['wageTaxCertificate','salaryStatement','pension','rentals'])
  const prior = (part: typeof reader.used[number]) => person === 'A' && reader.used.includes(part)
  const evidence: AnnualFigure[] = []
  const gaps: string[] = []
  const gross = de?.bruttoarbeitslohn
  const francs = ch?.fields['bruttolohn-total']
  const rate = exchangeRateFromRecord(ch)
  if (de && typeof gross !== 'number') gaps.push('wage')
  if (ch && (typeof francs !== 'number' || !rate)) gaps.push('rate')
  const sources = [...(de ? [prior('wageTaxCertificate')] : []), ...(ch ? [prior('salaryStatement')] : [])]
  if (sources.length) {
    // A previous job must never be added to a current annual certificate silently.
    if (sources.includes(true) && sources.includes(false)) gaps.push('mixedYears')
    const cent = asCents((typeof gross === 'number' ? gross : 0) + (typeof francs === 'number' && rate ? convertRappen(francs, rate.rate) : 0))
    if (!gaps.length) evidence.push({ kind: 'wage', cent, currency:de && ch ? 'both' : ch ? 'CHF' : 'EUR', prior: sources.every(Boolean),
      ...(rate ? { rate: rate.rate, rateSource: rate.mode, rateMonth: rate.month } : {}) })
  }
  if (typeof pension?.jahresbetrag === 'number') evidence.push({ kind: 'pension', cent: pension.jahresbetrag, prior: prior('pension') })
  else if (pension) gaps.push('pension')
  if (rentals.length) {
    const carried = prior('rentals')
    const figures = rentals.map(r => rentalSurplus(r, carried ? year - 1 : year))
    if (figures.some(r => r.kind !== 'known')) gaps.push('rent')
    else evidence.push({ kind: 'rent', prior: carried, cent: asCents(figures.reduce((n,r) => n + (r.kind === 'known' ? r.surplusEur : 0), 0)) })
  }
  return { evidence, gaps }
}

export async function monthlyForecast(reader: StandInTaxCaseReader, owner: string, year: number, today: string,
  status: TaxEstimateStatus, drafts: YearDraftService, business?: BusinessEstimateSource): Promise<MonthlyForecastDto> {
  const { coupling } = await reader.read(owner, year, ['coupling'])
  const other = jointPartnerOf(coupling, owner)
  const ids = other && isShadowId(other) && coupling?.personAUserId === owner ? [owner, other] : [owner]
  const entries: (PlanningPerson & { revision: number })[] = []
  for (const userId of ids) {
    const person = userId === owner ? 'A' : 'B'
    const { payload, revision } = await drafts.read({ userId, taxYear: year, area: 'plan' })
    const plan: MonthlyPlan = payload ? JSON.parse(payload) : { income: [], rates: [], saved: asCents(0) }
    const { evidence, gaps } = await reference(reader, userId, year, person)
    const result = await business?.estimateInput(owner, year, person)
    if (result) evidence.push({ kind: 'business', cent: asCents(businessTotal(result.business)), prior: false })
    entries.push({ person, evidence, gaps, plan, revision })
  }
  const base = status.kind !== 'spanne' ? undefined : { balance: status.result, taxable: status.taxableIncome,
    joint: !!status.jointAssessment, included: status.prepayments ?? asCents(0) }
  const remaining = 12 - Number(today.slice(5,7))
  const { people, reserve, saved, included } = projectHousehold(year, entries, remaining, base)
  return {
    remaining, savedEur: saved, includedEur: included,
    ...(reserve ? { balance: reserve.remainingBalance, need: reserve.need, openEur: reserve.open, paidEur: reserve.paid } : {}),
    people: entries.map(({ person, evidence, revision, gaps }, i) => {
      const { issues, total } = people[i]!
      return { person, revision, gaps, issues, evidence: evidence.map(({cent, ...item}) => ({...item, amountEur: cent})),
        ...(total === null ? {} : { totalEur: total }) }
    }),
  }
}
