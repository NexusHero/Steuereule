import { Inject, Injectable, Optional } from '@nestjs/common'
import { ConflictError, InvalidInputError, NotFoundError } from '../common/domain-error.js'
import { CHILDCARE_PROVIDER_WIDTH_PT, calculateDifferentialChildBenefit, fitsPrintBox, isValidChildBirthDate, calculateChildrenStatus, type ChildData } from '@steuereule/core'
import { AuditService } from '../audit/audit.service.js'
import { CROSS_BORDER_SALARY_STATEMENT_REPOSITORY, type CrossBorderSalaryStatementRepository } from '../ch-salary-certificate/ch-salary-certificate.repository.js'
import { HouseholdAccessService } from '../household-core/household-access.service.js'
import { PARTNER_COUPLING_REPOSITORY, type PartnerCouplingRepository } from '../link/link.repository.js'
import { couplingVisibleTo } from '../link/partner-consent.js'
import { CHILD_REPOSITORY, type ChildRecord, type ChildRepository } from './child.repository.js'
import { childAllowancesEur } from './swiss-allowance.js'
import type { CreateChildDto, ChildrenResponseDto, ChildResponseDto, UpdateChildDto } from './dto/child.dto.js'

function toChildData(r: ChildRecord, effectiveSwissEur: number | null): ChildData {
  return {
    id: r.id,
    firstName: r.firstName,
    lastName: r.lastName,
    birthDate: r.geburtsdatum,
    taxId: r.taxId,
    childBenefit: r.childBenefitClaimEur ? Number(r.childBenefitClaimEur) : null,
    swissFamilyAllowanceEur: effectiveSwissEur,
  }
}

function toDto(r: ChildRecord, effectiveSwissEur: number | null, year: number): ChildResponseDto {
  const diff = effectiveSwissEur != null ? calculateDifferentialChildBenefit(r.geburtsdatum, year, effectiveSwissEur) : null
  return {
    id: r.id,
    sequenceNumber: r.sequenceNumber,
    firstName: r.firstName,
    lastName: r.lastName,
    geburtsdatum: r.geburtsdatum,
    taxId: r.taxId,
    childBenefitClaimEur: r.childBenefitClaimEur,
    kinship: r.kinship,
    kinshipB: r.kinshipB,
    familyBenefitsOffice: r.familyBenefitsOffice,
    domesticResidenceAllYear: r.domesticResidenceAllYear,
    otherParent: r.otherParent,
    otherParentName: r.otherParentName,
    otherParentBirthDate: r.otherParentBirthDate,
    otherParentAddress: r.otherParentAddress,
    otherParentKind: r.otherParentKind,
    otherParentDiedOn: r.otherParentDiedOn,
    registeredWithMeAllYear: r.registeredWithMeAllYear,
    childBenefitToMeAllYear: r.childBenefitToMeAllYear,
    healthBasicEur: r.healthBasicEur,
    careEur: r.careEur,
    childcareEur: r.childcareEur ?? null,
    childcareProvider: r.childcareProvider ?? null,
    childcareFrom: r.childcareFrom ?? null,
    childcareTo: r.childcareTo ?? null,
    swissFamilyAllowancePayer: r.swissFamilyAllowancePayer ?? null,
    healthInsuranceAbroad: r.healthInsuranceAbroad ?? null,
    swissFamilyAllowanceEur: effectiveSwissEur != null ? String(effectiveSwissEur) : null,
    // A share of a parent's allowances, not entered for the child: the mask offers it, it does not store it (ADR-0088).
    swissFamilyAllowanceDerived: !r.swissFamilyAllowanceEur && effectiveSwissEur != null,
    // A year outside the tax parameters has no German claim, so neither figure (the mask shows them as open).
    differentialChildBenefitEur: diff != null && !('kind' in diff) ? String(diff.differentialChildBenefit) : null,
    totalClaimEur: diff != null && !('kind' in diff) ? String(diff.totalClaim) : null,
  }
}

/**
 * Anlage Kind Z. 67 takes the provider only as wide as its box prints (the same rule the mask applies):
 * a longer text would be stored here and refused by the printout after payment (ADR-0090).
 */
function assertProviderFitsFormLine(provider: string | null | undefined): void {
  if (provider == null || fitsPrintBox(provider.trim(), CHILDCARE_PROVIDER_WIDTH_PT)) return
  throw new InvalidInputError('BETREUUNG_ANBIETER_ZU_LANG', 'The childcare provider is longer than the line of Anlage Kind (Zeile 67) prints.')
}

/** The code of the refusal when a capped create finds the year full. */
export const TOO_MANY_CHILDREN = 'TOO_MANY_CHILDREN'

@Injectable()
export class ChildrenService {
  constructor(
    @Inject(CHILD_REPOSITORY) private readonly repository: ChildRepository,
    @Inject(AuditService) private readonly auditService: AuditService,
    @Optional() @Inject(CROSS_BORDER_SALARY_STATEMENT_REPOSITORY) private readonly chSalaryCertificate?: CrossBorderSalaryStatementRepository,
    @Optional() @Inject(PARTNER_COUPLING_REPOSITORY) private readonly link?: PartnerCouplingRepository,
    @Optional() @Inject(HouseholdAccessService) private readonly household?: HouseholdAccessService,
  ) {}

  /** A linked spouse with an own account works on the shared children of A's return (#452 decision 7). */
  private owner(userId: string, taxYear: number): Promise<string> {
    return this.household ? this.household.householdOwner(userId, taxYear) : Promise.resolve(userId)
  }

  /** The Swiss Kinderzulage of each child: its own amount or its share of the paying parent's (ADR-0088). */
  private async allowancesEur(userId: string, year: number, records: readonly ChildRecord[]): Promise<(number | null)[]> {
    if (!this.chSalaryCertificate || records.length === 0) return records.map(() => null)
    const own = await this.chSalaryCertificate.findForUserAndYear(userId, year)
    const k = this.link ? couplingVisibleTo(await this.link.findByUserAndYear(userId, year), userId) : null
    const spouse = k?.filingType === 'zusammen' && k.personBUserId ? await this.chSalaryCertificate.findForUserAndYear(k.personBUserId, year) : null
    return childAllowancesEur(records, own, spouse)
  }

  private async toResponse(userId: string, records: ChildRecord[], year: number): Promise<ChildrenResponseDto> {
    const allowances = await this.allowancesEur(userId, year, records)
    const data = records.map((r, i) => toChildData(r, allowances[i] ?? null))
    const status = calculateChildrenStatus(data, year)
    return {
      kinder: records.map((r, i) => toDto(r, allowances[i] ?? null, year)),
      count: status.count,
      childBenefitSum: status.childBenefitSum,
      totalAllowance: status.totalAllowance,
      swissFamilyAllowanceSum: status.swissFamilyAllowanceSum,
      differentialChildBenefitSum: status.differentialChildBenefitSum,
    }
  }

  async list(userId: string, taxYear: number): Promise<ChildrenResponseDto> {
    const owner = await this.owner(userId, taxYear)
    const records = await this.repository.listForUserAndYear(owner, taxYear)
    if (records.length > 0) {
      await this.auditService.append({ userId, action: 'READ', resource: 'kind' })
    }
    return this.toResponse(owner, records, taxYear)
  }

  /** With `maxChildren`, a year already holding that many refuses with `TOO_MANY_CHILDREN` (the assistant's cap, ADR-0052 amendment 9). */
  async create(userId: string, taxYear: number, dto: CreateChildDto, maxChildren?: number): Promise<ChildrenResponseDto> {
    if (!isValidChildBirthDate(dto.geburtsdatum, taxYear)) {
      throw new InvalidInputError('GEBURTSDATUM_INVALID', 'The birth date is not valid for this tax year.')
    }
    assertProviderFitsFormLine(dto.childcareProvider)
    const owner = await this.owner(userId, taxYear)
    const created = maxChildren === undefined ? await this.repository.create(owner, taxYear, dto) : await this.repository.create(owner, taxYear, dto, maxChildren)
    if (created === null) throw new ConflictError(TOO_MANY_CHILDREN, 'The tax year already holds the most children this caller may add.')
    const records = await this.repository.listForUserAndYear(owner, taxYear)
    return this.toResponse(owner, records, taxYear)
  }

  async update(userId: string, taxYear: number, id: string, dto: UpdateChildDto): Promise<ChildrenResponseDto> {
    if (dto.geburtsdatum && !isValidChildBirthDate(dto.geburtsdatum, taxYear)) {
      throw new InvalidInputError('GEBURTSDATUM_INVALID', 'The birth date is not valid for this tax year.')
    }
    assertProviderFitsFormLine(dto.childcareProvider)
    const owner = await this.owner(userId, taxYear)
    const updated = await this.repository.update(owner, taxYear, id, dto)
    if (!updated) {
      throw new NotFoundError('KIND_NOT_FOUND', `Kind "${id}" does not exist for this account.`)
    }
    await this.household?.recordChildEdit(userId, id, dto)
    const records = await this.repository.listForUserAndYear(owner, taxYear)
    return this.toResponse(owner, records, taxYear)
  }

  async delete(userId: string, taxYear: number, id: string): Promise<ChildrenResponseDto> {
    const owner = await this.owner(userId, taxYear)
    const deleted = await this.repository.delete(owner, taxYear, id)
    if (!deleted) {
      throw new NotFoundError('KIND_NOT_FOUND', `Kind "${id}" does not exist for this account.`)
    }
    const records = await this.repository.listForUserAndYear(owner, taxYear)
    return this.toResponse(owner, records, taxYear)
  }
}
