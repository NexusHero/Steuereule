import { incomeAnswers } from '../interview/answers.js'
import { Inject, Injectable } from '@nestjs/common'
import {
  formatGermanDate,
  appealDeadlineEnd,
  type Answers,
  generateOwlCards,
  homeOfficeDaysFromInterview,
  PROFESSION_VALUES,
  type Profession,
  LEGAL_STATUS_DATE,
  type OwlArchiveYear,
  type OwlInputFacts,
  type KiPort,
} from '@steuereule/core'
import { COMMUTE_REPOSITORY, type CommuteInputs, type CommuteRepository } from '../commute/commute.repository.js'
import { AuditService } from '../audit/audit.service.js'
import { ASSESSMENT_REPOSITORY, type AssessmentRecord, type AssessmentRepository } from '../assessment/assessment.repository.js'
import { todayInBerlin } from '../deadlines/deadlines.service.js'
import {
  INTERVIEW_ANSWER_REPOSITORY,
  type InterviewAnswerRepository,
} from '../interview/interview-answer.repository.js'
import { KI_PORT, checkPiiFree } from '../ki/ki.adapter.js'
import { CHILD_REPOSITORY, type ChildRepository } from '../children/child.repository.js'
import {
  OWL_SETTING_REPOSITORY,
  OWL_CARD_DISMISSAL_REPOSITORY,
  type OwlSettingRepository,
  type OwlCardDismissalRepository,
} from './owl-mode.repository.js'
import type { OwlSettingResponseDto, OwlCardsResponseDto } from './dto/owl-mode.dto.js'

function professionFrom(value: string | undefined): Profession | undefined {
  return (PROFESSION_VALUES as readonly string[]).includes(value ?? '') ? (value as Profession) : undefined
}

// A confirmed count already feeds the estimate. Never replace it (including
// a known zero) or a deliberate waiver with an interview frequency.
function unreviewedDays(answers: Answers, saved: CommuteInputs | null) {
  if (saved && (saved.claimHomeOffice === false || saved.homeOfficeDaysKnown || saved.homeOfficeDays > 0)) return null
  return homeOfficeDaysFromInterview(answers)
}

function archiveYear(
  assessment: AssessmentRecord | null,
  homeOfficeDays: number | null,
  today: string,
): OwlArchiveYear | null {
  if (!assessment?.assessmentDate || assessment.status === 'einspruch-eingelegt') return null
  const deadlineEnd = appealDeadlineEnd(assessment.assessmentDate)
  if (deadlineEnd < today || !homeOfficeDays) return null
  return {
    taxYear: assessment.taxYear,
    assessmentDate: formatGermanDate(assessment.assessmentDate),
    appealPossibleUntil: formatGermanDate(deadlineEnd),
    homeOfficeDays,
  }
}

@Injectable()
export class OwlModeService {
  constructor(
    @Inject(OWL_SETTING_REPOSITORY) private readonly settingRepo: OwlSettingRepository,
    @Inject(OWL_CARD_DISMISSAL_REPOSITORY) private readonly dismissalRepo: OwlCardDismissalRepository,
    @Inject(CHILD_REPOSITORY) private readonly childrenRepo: ChildRepository,
    @Inject(INTERVIEW_ANSWER_REPOSITORY) private readonly interviewRepo: InterviewAnswerRepository,
    @Inject(ASSESSMENT_REPOSITORY) private readonly assessmentRepo: AssessmentRepository,
    @Inject(COMMUTE_REPOSITORY) private readonly commute: CommuteRepository,
    @Inject(KI_PORT) private readonly kiPort: KiPort,
    @Inject(AuditService) private readonly auditService: AuditService,
  ) {}

  async getSetting(userId: string): Promise<OwlSettingResponseDto> {
    const row = await this.settingRepo.findByUserId(userId)
    await this.auditService.append({ userId, action: 'READ', resource: 'eulen_einstellung' })
    return {
      enabled: row?.enabled ?? false,
      enabledAt: row?.enabledAt ? row.enabledAt.toISOString() : null,
    }
  }

  async setSetting(userId: string, enabled: boolean): Promise<OwlSettingResponseDto> {
    const row = await this.settingRepo.setEnabled(userId, enabled)
    return {
      enabled: row.enabled,
      enabledAt: row.enabledAt ? row.enabledAt.toISOString() : null,
    }
  }

  async getCards(userId: string, taxYear: number, today = todayInBerlin()): Promise<OwlCardsResponseDto> {
    const result = await this.getAdvisorCards(userId, taxYear, today)
    const cards = await Promise.all(
      result.cards.map(async ({ sourceId, ...card }) => ({
        ...card,
        sourceTranslated: await this.kiPort.explainSource(sourceId),
      })),
    )
    return { ...result, cards }
  }

  // The advisor needs the actual source for each hint. Only the display DTO
  // substitutes the user-facing explanation for the catalog identifier.
  async getAdvisorCards(userId: string, taxYear: number, today = todayInBerlin()) {
    const setting = await this.settingRepo.findByUserId(userId)
    const enabled = setting?.enabled ?? false
    if (!enabled) {
      return {
        enabled: false,
        cards: [],
        legalStatus: LEGAL_STATUS_DATE,
      }
    }

    const [kinder, dismissedItems, interviewRows, lastYearInterviewRows, lastYearAssessment, work, priorWork] = await Promise.all([
      this.childrenRepo.listForUserAndYear(userId, taxYear),
      this.dismissalRepo.listForUserAndYear(userId, taxYear),
      this.interviewRepo.findAllForUserAndYear(userId, taxYear),
      this.interviewRepo.findAllForUserAndYear(userId, taxYear - 1),
      this.assessmentRepo.findForUserAndYear(userId, taxYear - 1),
      this.commute.findForUserAndYear(userId, taxYear),
      this.commute.findForUserAndYear(userId, taxYear - 1),
    ])

    const { answers, values } = incomeAnswers(interviewRows)
    const { answers: lastYearAnswers, values: previous } = incomeAnswers(lastYearInterviewRows)
    const donationsCent = previous['spenden-betrag']
    const archive = archiveYear(lastYearAssessment, unreviewedDays(lastYearAnswers, priorWork), today)

    const input: OwlInputFacts = {
      taxYear,
      hasTraining: answers['fortbildung'] === 'Ja',
      profession: professionFrom(answers['beruf']),
      homeOfficeDays: unreviewedDays(answers, work),
      lastYearFacts: typeof values['spenden-betrag'] !== 'number' && typeof donationsCent === 'number' ? { donationsCent } : null,
      childrenPerInterview: answers['kinder'] !== undefined && answers['kinder'] !== 'Nein',
      hasChildrenRecorded: kinder.length > 0,
      archiveYears: archive ? [archive] : [],
      dismissedFingerprints: dismissedItems,
    }

    checkPiiFree(input)
    const cards = generateOwlCards(input)
    await this.auditService.append({ userId, action: 'READ', resource: 'eulen_karten' })

    return {
      enabled: true,
      cards,
      legalStatus: LEGAL_STATUS_DATE,
    }
  }

  async dismissCard(userId: string, taxYear: number, fingerprint: string): Promise<void> {
    await this.dismissalRepo.dismiss(userId, taxYear, fingerprint)
  }
}
