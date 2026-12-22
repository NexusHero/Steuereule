import { DecisionEntry } from '../receipts/public/DecisionEntry'
import { useState } from 'react'
import { ScrollView, View, Text } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, Chip, Option, useTheme, type Breakpoint } from '@steuereule/ui'
import {
  JOB_VALUES,
  FOREIGN_VALUES,
  MARITAL_STATUS_VALUES,
  KINDER_VALUES,
  PARTNER_JOB_VALUES,
  hasWageJob,
  isBusinessJob,
  PARTNER_FOREIGN_VALUES,
  GERMAN_JOB_VALUES,
  QUESTION_ORDER,
  type Answers,
  type QuestionId,
} from '@steuereule/core'
import { APP_NS } from '../../i18n/resources'
import { isRunningTaxYear, selectableTaxYears, useTaxYearClock } from '../../config/taxYear'
import { makeInterviewStyles } from './styles'
import { PostErrorNotice, type PostError } from './PostErrorNotice'
import { StepIndicator } from '../shared/StepIndicator'
import { BackButton, BackButtonSpacer } from '../shared/BackButton'

interface OptionSpec<V extends string> {
  readonly value: V
  readonly labelKey: string
}

const JOB_OPTIONS: ReadonlyArray<OptionSpec<(typeof JOB_VALUES)[number]>> = [
  { value: 'Angestellt', labelKey: 'interview.job.options.angestellt' },
  { value: 'Selbstständig', labelKey: 'interview.job.options.selbststaendig' },
  { value: 'Beides', labelKey: 'interview.job.options.beides' },
  { value: 'Rente', labelKey: 'interview.job.options.rente' },
]
const FOREIGN_OPTIONS: ReadonlyArray<OptionSpec<(typeof FOREIGN_VALUES)[number]>> = [
  { value: 'Ja, in die Schweiz', labelKey: 'interview.ausland.options.schweiz' },
  { value: 'In ein anderes Land', labelKey: 'interview.ausland.options.andereLand' },
  { value: 'Nein', labelKey: 'interview.ausland.options.nein' },
]
const KINDER_OPTIONS: ReadonlyArray<OptionSpec<(typeof KINDER_VALUES)[number]>> = [
  { value: 'Nein', labelKey: 'interview.kinder.options.nein' },
  { value: '1 Kind', labelKey: 'interview.kinder.options.einKind' },
  { value: '2 oder mehr', labelKey: 'interview.kinder.options.mehrere' },
]
const MARITAL_STATUS_OPTIONS: ReadonlyArray<OptionSpec<(typeof MARITAL_STATUS_VALUES)[number]>> = [
  { value: 'Ledig', labelKey: 'interview.familienstand.options.ledig' },
  { value: 'Verheiratet', labelKey: 'interview.familienstand.options.verheiratet' },
  { value: 'Geschieden oder getrennt', labelKey: 'interview.familienstand.options.geschieden' },
  { value: 'Verwitwet', labelKey: 'interview.familienstand.options.verwitwet' },
]

const PENSION_BUSINESS_OPTIONS: ReadonlyArray<OptionSpec<'Ja' | 'Nein'>> = [
  { value: 'Ja', labelKey: 'interview.renteSelbststaendig.options.ja' },
  { value: 'Nein', labelKey: 'interview.renteSelbststaendig.options.nein' },
]

const PARTNER_JOB_OPTIONS: ReadonlyArray<OptionSpec<(typeof PARTNER_JOB_VALUES)[number]>> = [
  { value: 'Angestellt', labelKey: 'interview.partnerJob.options.angestellt' },
  ...JOB_OPTIONS.filter(({ value }) => isBusinessJob(value)),
  { value: 'Rente', labelKey: 'interview.partnerJob.options.rente' },
  { value: 'Nicht berufstätig', labelKey: 'interview.partnerJob.options.keine' },
]
const PARTNER_FOREIGN_OPTIONS: ReadonlyArray<OptionSpec<(typeof PARTNER_FOREIGN_VALUES)[number]>> = [
  { value: 'Ja, in die Schweiz', labelKey: 'interview.partnerAusland.options.schweiz' },
  { value: 'Nein', labelKey: 'interview.partnerAusland.options.nein' },
]
const GERMAN_JOB_OPTIONS: ReadonlyArray<OptionSpec<(typeof GERMAN_JOB_VALUES)[number]>> = [
  { value: 'Nur in der Schweiz', labelKey: 'interview.deJob.options.nurSchweiz' },
  { value: 'Auch in Deutschland', labelKey: 'interview.deJob.options.auchDeutschland' },
]
const PARTNER_GERMAN_JOB_OPTIONS: ReadonlyArray<OptionSpec<(typeof GERMAN_JOB_VALUES)[number]>> = [
  { value: 'Nur in der Schweiz', labelKey: 'interview.partnerDeJob.options.nurSchweiz' },
  { value: 'Auch in Deutschland', labelKey: 'interview.partnerDeJob.options.auchDeutschland' },
]

export const QUESTION_COPY: Record<QuestionId, { readonly titleKey: string; readonly helpKey: string; readonly options: ReadonlyArray<OptionSpec<string>> }> = {
  job: { titleKey: 'interview.job', helpKey: 'interview.job.help', options: JOB_OPTIONS },
  'rente-selbststaendig': { titleKey: 'interview.renteSelbststaendig', helpKey: 'interview.renteSelbststaendig.help', options: PENSION_BUSINESS_OPTIONS },
  ausland: { titleKey: 'interview.ausland', helpKey: 'interview.ausland.help', options: FOREIGN_OPTIONS },
  'de-job': { titleKey: 'interview.deJob', helpKey: 'interview.deJob.help', options: GERMAN_JOB_OPTIONS },
  kinder: { titleKey: 'interview.kinder', helpKey: 'interview.kinder.help', options: KINDER_OPTIONS },
  familienstand: { titleKey: 'interview.familienstand', helpKey: 'interview.familienstand.help', options: MARITAL_STATUS_OPTIONS },
  'partner-job': { titleKey: 'interview.partnerJob', helpKey: 'interview.partnerJob.help', options: PARTNER_JOB_OPTIONS },
  'partner-ausland': { titleKey: 'interview.partnerAusland', helpKey: 'interview.partnerAusland.help', options: PARTNER_FOREIGN_OPTIONS },
  'partner-de-job': { titleKey: 'interview.partnerDeJob', helpKey: 'interview.partnerDeJob.help', options: PARTNER_GERMAN_JOB_OPTIONS },
}

/**
 * One continuous count over the minimal gate and the partner questions (UX review H4): the partner
 * questions are steps 5 and 6 after „Verheiratet“, never a restart at 0.
 */
export function interviewProgress(questionId: QuestionId, answers: Answers): { readonly step: number; readonly total: number } {
  const partnerSteps: readonly QuestionId[] =
    answers.familienstand !== 'Verheiratet'
      ? []
      : answers['partner-job'] !== undefined && !hasWageJob(answers['partner-job'])
        ? ['partner-job']
        : answers['partner-ausland'] === 'Ja, in die Schweiz'
          ? ['partner-job', 'partner-ausland', 'partner-de-job']
          : ['partner-job', 'partner-ausland']
  // A cross-border commuter is asked about a German job right after Switzerland (ADR-0079).
  const base: readonly QuestionId[] = answers.ausland === 'Ja, in die Schweiz' && answers.job !== 'Rente' ? [...QUESTION_ORDER.slice(0, 2), 'de-job', ...QUESTION_ORDER.slice(2)] : QUESTION_ORDER
  // A pensioner is asked about a business right after the job, once the switch puts the question (ADR-0101 §22).
  const pensionBusiness = answers.job === 'Rente' && (questionId === 'rente-selbststaendig' || answers['rente-selbststaendig'] !== undefined)
  const own: readonly QuestionId[] = pensionBusiness ? [base[0] as QuestionId, 'rente-selbststaendig', ...base.slice(1)] : base
  const all: readonly QuestionId[] = [...own, ...partnerSteps]
  const index = all.indexOf(questionId)
  return { step: index === -1 ? all.length - 1 : index, total: all.length }
}

interface QuestionScreenProps {
  readonly selfEmployment?: boolean
  readonly questionId: QuestionId
  /** The answers so far — they decide the count and the wording (e.g. a pensioner's foreign question). */
  readonly answers?: Answers
  readonly canGoBack: boolean
  readonly onAnswer: (value: string) => void
  readonly onBack: () => void
  readonly bp: Breakpoint
  readonly notice: PostError | null
  readonly taxYear: number
  /** K2: lets the user switch the tax year from the first question; absent → no switch. */
  readonly onChangeYear?: (year: number) => void
}

export function QuestionScreen({ selfEmployment, questionId, answers = {}, canGoBack, onAnswer, onBack, bp, notice, taxYear, onChangeYear }: QuestionScreenProps) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const styles = makeInterviewStyles(t)
  const baseCopy = QUESTION_COPY[questionId]
  // A pensioner does not commute: the same answer values, asked the way that fits (UX review M3).
  const copy =
    questionId === 'ausland' && answers.job === 'Rente'
      ? { ...baseCopy, titleKey: 'interview.auslandRente', helpKey: 'interview.auslandRente.help' }
      : baseCopy
  const { step: stepIndex, total } = interviewProgress(questionId, answers)

  return (
    <ScrollView contentContainerStyle={bp === 's' ? styles.screen : styles.wideScreen} testID="screen-container">
      <View style={styles.headerRow}>
        {canGoBack ? (
          <BackButton accessibilityLabel={tr('onboarding.back')} onPress={onBack} stepsBack />
        ) : (
          <BackButtonSpacer />
        )}
        <StepIndicator step={stepIndex} total={total} />
        <View style={styles.stepPill}>
          <Text style={styles.stepPillText}>{`${stepIndex + 1}/${total}`}</Text>
        </View>
      </View>

      <PostErrorNotice notice={notice} />

      <Text style={styles.heading}>
        {tr(`${copy.titleKey}.titleBefore`)}
        <Text style={styles.mark}>{tr(`${copy.titleKey}.titleMark`)}</Text>
        {tr(`${copy.titleKey}.titleAfter`, { taxYear })}
      </Text>
      <Text style={styles.help}>{tr(copy.helpKey)}</Text>
      {questionId === 'job' && onChangeYear ? <YearSwitch taxYear={taxYear} onChangeYear={onChangeYear} /> : null}

      {copy.options.filter((opt) => questionId !== 'partner-job' || selfEmployment || !isBusinessJob(opt.value)).map((opt) => (
        <Option key={opt.value} onPress={() => onAnswer(opt.value)} testID={`interview-option-${questionId}-${opt.value}`}>
          {tr(opt.labelKey)}
        </Option>
      ))}
      <DecisionEntry year={taxYear} />
    </ScrollView>
  )
}

/** K2: a quiet "Anderes Jahr" link under the first question that unfolds the other selectable years. */
function YearSwitch({ taxYear, onChangeYear }: { readonly taxYear: number; readonly onChangeYear: (year: number) => void }) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const [open, setOpen] = useState(false)
  useTaxYearClock()
  if (!open) {
    return (
      <View style={{ alignSelf: 'flex-start', marginBottom: t.space.s3 }}>
        <Button variant="ghost" onPress={() => setOpen(true)} testID="interview-anderes-jahr">
          {tr('interview.anderesJahr')}
        </Button>
      </View>
    )
  }
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.s2, marginBottom: t.space.s3 }} accessibilityLabel={tr('cockpit.jahrAuswahl')}>
      {selectableTaxYears().filter((year) => year !== taxYear).map((year) => (
        <Chip key={year} active={false} onPress={() => onChangeYear(year)} testID={`interview-jahr-${year}`}>
          {isRunningTaxYear(year) ? tr('cockpit.jahrLaeuft', { jahr: year }) : String(year)}
        </Chip>
      ))}
    </View>
  )
}
