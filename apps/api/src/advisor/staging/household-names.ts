import { Inject, Injectable } from '@nestjs/common'
import { childNamedIn, type AssignmentMember } from '@steuereule/core'
import { CHILD_REPOSITORY, type ChildRepository } from '../../children/child.repository.js'
import { LinkService } from '../../link/link.service.js'
import { PROFILE_REPOSITORY, type ProfileRepository } from '../../profile/profile.repository.js'
import type { HouseholdNames } from '../../receipt/document-staging.port.js'
import { AdvisorCaseDigest } from '../advisor-case-digest.js'

/**
 * The names of the household, only to tell whose a document is and to scrub them from a document's text
 * before a model reads it. They never go into a draft, a message or a prompt.
 */
@Injectable()
export class HouseholdNameLookup {
  constructor(
    @Inject(AdvisorCaseDigest) private readonly caseDigest: AdvisorCaseDigest,
    @Inject(PROFILE_REPOSITORY) private readonly profileRepo: ProfileRepository,
    @Inject(LinkService) private readonly link: LinkService,
    @Inject(CHILD_REPOSITORY) private readonly childRepo: ChildRepository,
  ) {}

  /** Every name that must not reach a model, for scrubbing a document's text before it is read. */
  async knownNamesForScrubbing(userId: string, taxYear: number): Promise<string[]> {
    return this.caseDigest.knownNamesForScrubbing(userId, taxYear)
  }

  /** The names on record for Person A and, in a joint return, Person B. */
  async householdNames(userId: string, taxYear: number): Promise<HouseholdNames> {
    const [profile, spouse] = await Promise.all([this.profileRepo.findByUserId(userId), this.link.spouseForAdvisor(userId, taxYear)])
    return {
      A: { firstName: profile?.firstName ?? null, lastName: profile?.lastName ?? null },
      B: spouse ? { firstName: spouse.firstName, lastName: spouse.lastName, recordable: spouse.recordable } : null,
    }
  }

  /** The household of the year for the assignment of documents (ADR-0092): A, B in a joint return and the children. */
  async householdMembers(userId: string, taxYear: number): Promise<AssignmentMember[]> {
    const names = await this.householdNames(userId, taxYear)
    const children = await this.childRepo.listForUserAndYear(userId, taxYear)
    return [
      { ref: 'A', ...names.A },
      ...(names.B ? [{ ref: 'B' as const, firstName: names.B.firstName, lastName: names.B.lastName }] : []),
      ...children.map((c) => ({ ref: `kind:${c.id}` as const, firstName: c.firstName || null, lastName: c.lastName || null })),
    ]
  }

  /**
   * The child a receipt is about: the only child of the year, or among several the one the document names
   * (ADR-0086). Null when it stays unclear; `children` says how many there are, for the question to the user.
   */
  async childForReceipt(userId: string, taxYear: number, text: string): Promise<{ id: string | null; children: number }> {
    const children = await this.childRepo.listForUserAndYear(userId, taxYear)
    return { id: children.length === 0 ? null : childNamedIn(text, children), children: children.length }
  }
}
