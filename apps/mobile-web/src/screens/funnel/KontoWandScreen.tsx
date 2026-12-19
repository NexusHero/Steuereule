import { ScrollView, View, Text, type ViewStyle, type TextStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, Card, useTheme, useBreakpoint, type UiTheme } from '@steuereule/ui'
import { GERMAN_JOB_TOO, JOB_VALUES, KINDER_VALUES, RETENTION, hasWageJob, partnerDeclaresBusiness, type Answers } from '@steuereule/core'
import { defaultTaxYear } from '../../config/taxYear'
import { GuestPlan } from './GuestPlan'
import { APP_NS } from '../../i18n/resources'

import type { FunnelPath } from '../shared/funnelPath'
export type { FunnelPath } from '../shared/funnelPath'

export function pathFromAnswers(answers: Readonly<Record<string, string | undefined>>): FunnelPath {
  if (answers.job === 'Rente') return 'rente'
  if (answers.ausland === 'Ja, in die Schweiz') return 'ch'
  return 'angestellte'
}

export type GuestTopic = 'kapital' | 'vermietung'

export interface AccountWallScreenProps {
  readonly taxYear?: number
  readonly topics?: readonly GuestTopic[] | undefined
  readonly germanJob?: string | undefined
  readonly household?: Answers | undefined
  readonly job?: string | undefined
  readonly path: FunnelPath
  readonly onRegister: () => void
  readonly onLogin: () => void
  readonly onEdit?: () => void
  readonly onLater: () => void
  /** A registration from this browser that waits for its verification link (WEB-4). */
  readonly pendingVerificationEmail?: string | null
}

const STEPS: Record<FunnelPath, readonly string[]> = {
  angestellte: ['lstb', 'lebenslagen', 'sonderausgaben'],
  rente: ['rentenbescheid', 'kvpv'],
  ch: ['lohnausweis', 'nichtrueckkehrtage'],
}

function householdSteps(answers: Answers): string[] {
  const steps: string[] = []
  if (answers.familienstand === 'Verheiratet') {
    steps.push('partner')
    const job = answers['partner-job']
    if (hasWageJob(job)) {
      const swiss = answers['partner-ausland'] === 'Ja, in die Schweiz'
      if (swiss) steps.push('partnerCh')
      if (!swiss || answers['partner-de-job'] === GERMAN_JOB_TOO) steps.push('partnerDe')
    }
    if (job === 'Rente') steps.push('partnerRente')
    if (partnerDeclaresBusiness(answers)) steps.push('partnerBetrieb')
  }
  if (answers.kinder === KINDER_VALUES[1]) steps.push('kind')
  if (answers.kinder === KINDER_VALUES[2]) steps.push('kinder')
  return steps
}

export function AccountWallScreen({ taxYear = defaultTaxYear(), topics = [], household = {}, germanJob, job, path, onRegister, onLogin, onEdit, onLater, pendingVerificationEmail = null }: AccountWallScreenProps) {
  const t = useTheme()
  const bp = useBreakpoint()
  const { t: tr } = useTranslation(APP_NS)
  const styles = makeStyles(t)
  const [, selfEmployed] = JOB_VALUES
  const solo = job === selfEmployed
  const mixed = job === 'Beides'
  const topicsOnly = topics.length > 0 && !job
  const standard = topicsOnly ? [] : solo ? ['betrieb', 'lebenslagen', 'sonderausgaben'] : mixed ? [...STEPS[path], 'betrieb'] : STEPS[path]

  const switchCountry = !topicsOnly && path === 'ch' && germanJob === GERMAN_JOB_TOO
  const steps = [...standard, ...(switchCountry ? ['lstb', 'beideWege'] : []), ...(topicsOnly ? [] : householdSteps(household)), ...topics]
  return (
    <ScrollView contentContainerStyle={bp === 's' ? styles.screen : styles.wideScreen} testID="screen-container">
      <Text style={styles.heading} accessibilityRole="header">
        {tr('funnel.kontoWand.titleBefore')}
        {topicsOnly ? null : <Text style={styles.mark}>{solo ? tr('interview.job.options.selbststaendig') : mixed ? tr('interview.job.options.beides') : tr(`funnel.kontoWand.pfad.${path}`)}</Text>}
        {topics.map((topic, index) => <Text key={topic}>{topicsOnly && index === 0 ? '' : ' · '}{tr(`cockpit.kachel.${topic}.titel`)}</Text>)}
        {tr('funnel.kontoWand.titleAfter')}
      </Text>

      <Card>
        <Text style={styles.cardLabel}>{tr('funnel.kontoWand.nextLabel')}</Text>
        {steps.map((step, index) => (
          <View key={step} style={styles.stepRow}>
            <Text style={styles.stepNumber}>{index + 1}</Text>
            <Text style={styles.stepText}>{tr(`funnel.kontoWand.schritte.${step}`)}</Text>
          </View>
        ))}
      </Card>

      <GuestPlan year={taxYear} business={solo || mixed || steps.includes('partnerBetrieb')}
        steps={steps.map(step => tr(`funnel.kontoWand.schritte.${step}`))} />
      <Text style={styles.honest}>{tr('funnel.kontoWand.honest')}</Text>

      {pendingVerificationEmail !== null ? (
        <Card testID="konto-wand-bestaetigen">
          <Text style={styles.cardLabel} accessibilityRole="header">{tr('funnel.kontoWand.verify.heading')}</Text>
          <Text style={styles.help}>{tr('funnel.kontoWand.verify.body', { email: pendingVerificationEmail })}</Text>
          <Button onPress={onLogin} style={styles.cta} testID="konto-wand-bestaetigt-anmelden">
            {tr('funnel.kontoWand.verify.login')}
          </Button>
        </Card>
      ) : (
        <>
          <Button onPress={onRegister} style={styles.cta}>
            {tr('funnel.kontoWand.register')}
          </Button>
          <Button variant="ghost" onPress={onLogin} style={styles.secondaryCta}>
            {tr('funnel.kontoWand.login')}
          </Button>
        </>
      )}
      {/* A button like the two above, one width for all three: a small chip read as an afterthought (#682). */}
      {onEdit ? <Button variant="ghost" onPress={onEdit} style={styles.secondaryCta} testID="konto-wand-basis">{tr('guestEstimate.edit')}</Button> : null}
      <Button variant="ghost" onPress={onLater} style={styles.secondaryCta} testID="konto-wand-spaeter">
        {tr('funnel.kontoWand.later')}
      </Button>
      <Text style={styles.note}>{tr('funnel.kontoWand.note', { days: RETENTION.guestDataDays })}</Text>
    </ScrollView>
  )
}

function makeStyles(t: UiTheme) {
  const screen: ViewStyle = { ...t.layout.flow.narrow, paddingTop: t.space.s6, paddingBottom: t.space.s7 * 2 }
  const wideScreen: ViewStyle = { ...t.layout.flow.wide, paddingTop: t.space.s6, paddingBottom: t.space.s7 * 2 }
  const heading: TextStyle = {
    ...t.type.title,
    color: t.color.tinte,
    marginTop: t.space.s4,
    marginBottom: t.space.s5,
  }
  // "Funke ruhig": the key word is set in readable dark lime, no lime box behind it.
  const mark: TextStyle = { color: t.color.tinte }
  const help: TextStyle = { ...t.type.body, color: t.color.tinte2, marginBottom: t.space.s5 }
  const cardLabel: TextStyle = {
    ...t.type.meta,
    color: t.color.tinte2,
    textTransform: 'uppercase',
    letterSpacing: 0.08 * t.size.xs,
    marginBottom: t.space.s3,
  }
  const stepRow: ViewStyle = { flexDirection: 'row', alignItems: 'center', gap: t.space.s3, paddingVertical: t.space.s2 }
  const stepNumber: TextStyle = {
    ...t.type.metaLarge,
    width: 28,
    height: 28,
    lineHeight: 24,
    textAlign: 'center',
    borderWidth: t.space.kontur,
    borderColor: t.color.linie,
    borderRadius: t.radius.pille,
    backgroundColor: t.color.karte,
    color: t.color.tinte,
    fontVariant: ['tabular-nums'],
    overflow: 'hidden',
  }
  const stepText: TextStyle = { ...t.type.body, flex: 1, color: t.color.tinte }
  const honest: TextStyle = { ...t.type.small, color: t.color.tinte2, marginTop: t.space.s4 }
  const cta: ViewStyle = { marginTop: t.space.s5 }
  const secondaryCta: ViewStyle = { marginTop: t.space.s3 }
  const note: TextStyle = { ...t.type.small, color: t.color.tinte2, textAlign: 'center', marginTop: t.space.s3 }
  return { screen, wideScreen, heading, mark, help, cardLabel, stepRow, stepNumber, stepText, honest, cta, secondaryCta, note }
}
