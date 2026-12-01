import { Inject, Injectable } from '@nestjs/common'
import { PERSON_B_HANDLE, maskedSpans, replaceNamesWith, scrubUserMessagePii, type MaskedSpan } from '@steuereule/core'
import { LinkService } from '../../link/link.service.js'
import { PersonalDataConsentService } from '../../owl-mode/personal-data-consent.service.js'
import { PROFILE_REPOSITORY, type ProfileRepository } from '../../profile/profile.repository.js'
import { AdvisorCaseDigest } from '../advisor-case-digest.js'
import { OPENING_PLACEHOLDER } from '../advisor-opening.js'

/** The user's message as the model may read it, and what the masking took out (ADR-0091). */
export interface MaskedInput {
  /** The consent to personal data, read fresh: a revocation counts at once. */
  readonly consent: boolean
  /** The names scrubbed from the text and the history while the consent is missing. */
  readonly knownNames: readonly string[]
  /** The spouse's names, turned into „Person B“ while the consent is missing. */
  readonly spouseNames: readonly string[]
  /** The text the model reads. */
  readonly scrubbedUserText: string
  /** The masking took something out: the answer then offers the consent. A spouse turned into „Person B“ does not count. */
  readonly maskedPersonalData: boolean
  /** Where the model reads something else than the user wrote, kept with the message (ADR-0115 addendum). */
  readonly masked: readonly MaskedSpan[]
}

/**
 * Double PII shield: known names, Steuer-IDs, IBANs, emails and phones are scrubbed from the user's free text
 * before a model reads it. With the user's consent to personal data nothing is masked (ADR-0091).
 */
@Injectable()
export class TurnInputMasking {
  constructor(
    @Inject(PersonalDataConsentService) private readonly personalDataConsent: PersonalDataConsentService,
    @Inject(AdvisorCaseDigest) private readonly caseDigest: AdvisorCaseDigest,
    @Inject(LinkService) private readonly link: LinkService,
    @Inject(PROFILE_REPOSITORY) private readonly profileRepo: ProfileRepository,
  ) {}

  async mask(userId: string, taxYear: number, message: string, isOpening: boolean): Promise<MaskedInput> {
    const consent = await this.personalDataConsent.hasConsent(userId)
    const knownNames = consent ? [] : await this.caseDigest.knownNamesForScrubbing(userId, taxYear)
    // The spouse's name becomes the handle the owl drafts for („Person B“), not an anonymous stand-in.
    const spouse = isOpening ? null : await this.link.spouseForAdvisor(userId, taxYear)
    // A last name the couple shares stays a stand-in: it would turn the user into „Person B“ too.
    const ownProfile = isOpening ? null : await this.profileRepo.findByUserId(userId)
    const spouseNames = consent ? [] : [spouse?.firstName, spouse?.lastName !== ownProfile?.lastName ? spouse?.lastName : null].filter((name): name is string => !!name)
    const text = message.trim()
    const maskedText = isOpening ? OPENING_PLACEHOLDER : scrubUserMessagePii(replaceNamesWith(text, spouseNames, PERSON_B_HANDLE), knownNames)
    return {
      consent,
      knownNames,
      spouseNames,
      scrubbedUserText: consent && !isOpening ? text : maskedText,
      maskedPersonalData: !consent && !isOpening && scrubUserMessagePii(text, knownNames) !== text,
      masked: consent || isOpening ? [] : maskedSpans(text, maskedText),
    }
  }
}
