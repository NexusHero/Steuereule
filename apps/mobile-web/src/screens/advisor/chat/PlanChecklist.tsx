import { Pressable, Text, View, type TextStyle, type ViewStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useTheme, type UiTheme } from '@steuereule/ui'
import { APP_NS } from '../../../i18n/resources'
import type { AdvisorPlanView, PlanStepView } from '../CopilotBridgeProvider'
import { StrokeIcon, type StrokeIconName } from '../../../icons/StrokeIcon'
import { DisclosureLabel } from '../../shared/Glyphs'

/** A step's state as a line icon; an open step has none yet, only its place. */
const ICON: Readonly<Record<PlanStepView['status'], StrokeIconName | null>> = {
  offen: null,
  laeuft: 'status',
  erledigt: 'check',
  abgebrochen: 'close',
}

/**
 * The owl's plan above its answer (#451 decision 18): offen, läuft, erledigt as line icons, live while it
 * works; afterwards collapsed to „5 Schritte erledigt“ with a chevron. A view only: it never writes (decision 19).
 */
export interface PlanChecklistProps {
  readonly plan: AdvisorPlanView
  /**
   * Whether a finished plan is open. Held by the chat, not here: the plan is drawn in the running turn and
   * then above the stored answer, and an opened plan must not close when it moves from one to the other.
   */
  readonly expanded: boolean
  readonly onToggle: () => void
}

export function PlanChecklist({ plan, expanded, onToggle }: PlanChecklistProps) {
  const t = useTheme()
  const styles = makeStyles(t)
  const { t: tr } = useTranslation(APP_NS)
  const done = plan.steps.filter((s) => s.status === 'erledigt').length
  // A stopped plan stays open: what was done and what was cut off must stay visible (AC 14).
  const collapsible = plan.finished && !plan.steps.some((s) => s.status === 'abgebrochen')
  const open = !collapsible || expanded

  return (
    <View style={styles.box} testID="advisor-plan" accessibilityLabel={tr('advisor.plan.heading')}>
      {collapsible ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          aria-expanded={open}
          onPress={onToggle}
          testID="advisor-plan-toggle"
        >
          <DisclosureLabel open={open} closedDirection="right" style={styles.toggle}>
            {done === plan.steps.length
              ? tr('advisor.plan.summaryAll', { count: done })
              : tr('advisor.plan.summary', { count: done, total: plan.steps.length })}
          </DisclosureLabel>
        </Pressable>
      ) : (
        <Text style={styles.heading}>{tr('advisor.plan.heading')}</Text>
      )}
      {open
        ? plan.steps.map((step, index) => (
            <View key={`${index}-${step.text}`} style={styles.row} testID={`advisor-plan-step-${index + 1}`} accessibilityLabel={`${step.text}: ${tr(`advisor.plan.status.${step.status}`)}`}>
              <View style={styles.glyph} aria-hidden>
                {ICON[step.status] ? (
                  <StrokeIcon name={ICON[step.status]!} size={14} strokeWidth={2.5} color={step.status === 'erledigt' ? t.color.ki : t.color.tinte2} />
                ) : (
                  <View style={styles.openDot} />
                )}
              </View>
              <Text style={[styles.text, step.status === 'abgebrochen' && styles.textAborted]}>
                {step.text}
                {step.status === 'abgebrochen' ? ` · ${tr('advisor.plan.status.abgebrochen')}` : ''}
              </Text>
            </View>
          ))
        : null}
    </View>
  )
}

function makeStyles(t: UiTheme) {
  return {
    box: {
      gap: t.space.s1,
      padding: t.space.s3,
      borderRadius: t.radius.m,
      borderWidth: 1,
      borderColor: t.color.linieWeich,
      backgroundColor: t.color.karte,
      marginBottom: t.space.s2,
    } as ViewStyle,
    heading: { fontFamily: t.font.text, fontWeight: t.weight.fett, fontSize: t.size.s, color: t.color.tinte } as TextStyle,
    toggle: { fontFamily: t.font.text, fontWeight: t.weight.fett, fontSize: t.size.s, color: t.color.ki } as TextStyle,
    row: { flexDirection: 'row', gap: t.space.s2, alignItems: 'flex-start' } as ViewStyle,
    glyph: { width: 16, height: 20, alignItems: 'center', justifyContent: 'center' } as ViewStyle,
    openDot: { width: 10, height: 10, borderRadius: 5, borderWidth: 1.5, borderColor: t.color.tinte2 } as ViewStyle,
    text: { flex: 1, fontFamily: t.font.text, fontSize: t.size.s, color: t.color.tinte } as TextStyle,
    textAborted: { color: t.color.tinte2 } as TextStyle,
  }
}
