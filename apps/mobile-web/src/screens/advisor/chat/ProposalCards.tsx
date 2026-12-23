// The cards a draft of the owl is shown as: one field, a scanned certificate, two paths to choose from.
import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button } from '@steuereule/ui'
import { ADVISOR_LEGAL_SOURCES, PERSON_B_SCREENS, fieldLabel, formatDraftValue, formatEuro, isWithinEmployeeAllowance, type AdvisorActionProposal, type AdvisorLegalSource, type AdvisorTwoPathsProposal, type Screen } from '@steuereule/core'
import { APP_NS } from '../../../i18n/resources'
import { formLineForField } from '../../shared/formLineMapping'
import { makeStyles } from '../AdvisorChatPanel.styles'
import type { AdvisorChatDrafts } from '../AdvisorChat.types'
import { BookingDraftCard } from './BookingDraftCard'

/** A draft of the owl: one field of a mask, or (screen `buchung`, ADR-0101 §18) a booking of the self-employed. */
export function ActionProposalCardView(props: FieldProposalCardProps) {
  if (props.action.screen === 'buchung') {
    return <BookingDraftCard action={props.action} onApply={props.drafts.onApplyAction} onUndo={props.drafts.onUndoAction} onDismiss={props.drafts.onDismissAction} styles={props.styles} testIDPrefix={props.testIDPrefix} />
  }
  return <FieldProposalCard {...props} />
}

interface FieldProposalCardProps {
  readonly action: AdvisorActionProposal
  /** What the card does with the draft and who it is for (partner and own name: ADR-0073, the joint return names whose value it writes). */
  readonly drafts: Pick<AdvisorChatDrafts, 'onApplyAction' | 'onUndoAction' | 'onDismissAction' | 'onInspectMask' | 'partnerName' | 'ownName' | 'jointReturn'>
  readonly receiptLinked?: boolean | undefined
  readonly onSelectSource: (source: AdvisorLegalSource) => void
  readonly styles: ReturnType<typeof makeStyles>
  readonly testIDPrefix?: string
}

function FieldProposalCard({ action, drafts, receiptLinked, onSelectSource, styles, testIDPrefix = 'advisor-action' }: FieldProposalCardProps) {
  // `onDismissAction` refuses a pending draft (ADR-0073 Nachtrag): a draft the owl itself called wrong must not stay one tap from the return.
  const { onApplyAction: onApply, onUndoAction: onUndo, onDismissAction: onDismiss, onInspectMask, partnerName, ownName, jointReturn = false } = drafts
  const { t: tr } = useTranslation(APP_NS)
  const [busyStatus, setBusyStatus] = useState<AdvisorActionProposal['status'] | null>(null)
  const isBusy = busyStatus === action.status
  const legalSource = ADVISOR_LEGAL_SOURCES[action.sourceId]
  const companions = Object.entries(action.companionFields ?? {})

  async function handleApply() {
    if (!onApply || isBusy) return
    const startingStatus = action.status
    setBusyStatus(startingStatus)
    try {
      await onApply(action.actionId)
    } finally {
      setBusyStatus((current) => (current === startingStatus ? null : current))
    }
  }

  async function handleDismiss() {
    if (!onDismiss || isBusy) return
    const startingStatus = action.status
    setBusyStatus(startingStatus)
    try {
      await onDismiss(action.actionId)
    } finally {
      setBusyStatus((current) => (current === startingStatus ? null : current))
    }
  }

  async function handleUndo() {
    if (!onUndo || isBusy) return
    const startingStatus = action.status
    setBusyStatus(startingStatus)
    try {
      await onUndo(action.actionId)
    } finally {
      setBusyStatus((current) => (current === startingStatus ? null : current))
    }
  }

  return (
    <View style={styles.actionCard} testID={`${testIDPrefix}-card`}>
      <ProposalEffect action={action} styles={styles} testIDPrefix={testIDPrefix} />

      {action.effect === 'not-computable' && action.effectHint ? (
        <Text style={styles.actionReason} testID={`${testIDPrefix}-effect-hint`}>
          {action.effectHint}
        </Text>
      ) : null}

      {action.person === 'B' ? (
        <Text style={styles.receiptLinkedBadge} testID={`${testIDPrefix}-person`}>
          {tr('advisor.chat.forPerson', { name: partnerName?.trim() || tr('advisor.chat.personBFallback') })}
        </Text>
      ) : jointReturn && PERSON_B_SCREENS.has(action.screen) ? (
        <Text style={styles.receiptLinkedBadge} testID={`${testIDPrefix}-person`}>
          {ownName?.trim()
            ? tr('advisor.chat.forPerson', { name: ownName.trim() })
            : tr('advisor.chat.forYou')}
        </Text>
      ) : null}

      {receiptLinked ? (
        <Text style={styles.receiptLinkedBadge} testID={`${testIDPrefix}-receipt-badge`}>
          {tr('eule.workspace.provenanceReceiptOwl')}
        </Text>
      ) : null}

      <Pressable
        accessibilityRole={onInspectMask ? 'button' : 'text'}
        disabled={!onInspectMask}
        onPress={onInspectMask ? () => onInspectMask(action.screen, action.field) : undefined}
        style={styles.sourcePill}
        testID={`${testIDPrefix}-form-line`}
      >
        <Text style={styles.sourcePillText}>
          {formLineForField(action.screen, action.field).label}
        </Text>
      </Pressable>

      <View style={styles.diffBox}>
        <View style={styles.diffRow}>
          <Text style={styles.diffCaption}>{tr('advisor.chat.entryLabel')}</Text>
          <Text style={styles.diffValues}>
            {`${action.previousValue === null ? tr('advisor.chat.notRecorded') : formatDraftValue(action.screen, action.field, action.previousValue)} → `}
            <Text style={styles.diffNewValue}>{formatDraftValue(action.screen, action.field, action.newValue)}</Text>
          </Text>
        </View>
        {action.effect !== 'not-computable' ? (
          <View style={styles.diffRow}>
            <Text style={styles.diffCaption}>{tr('advisor.chat.refundSimulation')}</Text>
            <Text style={styles.diffValues}>
              {`${formatEuro(action.beforeRefundEur)} → `}
              <Text style={styles.diffNewValue}>{formatEuro(action.afterRefundEur)}</Text>
            </Text>
          </View>
        ) : null}
      </View>

      {/* Everything „Übernehmen“ writes is on the card: a companion value was written unseen (real-data run) */}
      {companions.length > 0 ? (
        <View style={styles.diffBox} testID={`${testIDPrefix}-companions`}>
          <Text style={styles.diffCaption}>{tr('advisor.chat.companionsLabel')}</Text>
          {companions.map(([field, value]) => (
            <Text key={field} style={styles.diffValues} testID={`${testIDPrefix}-companion-${field}`}>
              {`${companionLabel(action.screen, field)}: `}
              <Text style={styles.diffNewValue}>{value === 'true' ? tr('advisor.chat.companionYes') : value === 'false' ? tr('advisor.chat.companionNo') : formatDraftValue(action.screen, field, value)}</Text>
            </Text>
          ))}
        </View>
      ) : null}

      <Text style={styles.actionReason}>{action.reason}</Text>

      {legalSource ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => onSelectSource(legalSource)}
          style={styles.sourcePill}
        >
          <Text style={styles.sourcePillText}>
            {tr('advisor.chat.legalStatusDate', {
              paragraph: legalSource.paragraph,
              date: legalSource.legalStatusDate,
            })}
          </Text>
        </Pressable>
      ) : null}

      <View style={styles.actionFooter}>
        {action.status === 'superseded' ? (
          <Text style={styles.mutedStatusBadge} testID={`${testIDPrefix}-superseded-badge`}>
            {tr(action.supersededBy?.length ? 'advisor.chat.alternativeBadge' : 'advisor.chat.supersededBadge')}
          </Text>
        ) : action.status === 'dismissed' ? (
          <Text style={styles.mutedStatusBadge} testID={`${testIDPrefix}-dismissed-badge`}>
            {tr('advisor.chat.dismissedBadge')}
          </Text>
        ) : action.status === 'applied' ? (
          <View style={styles.appliedRow}>
            <Text style={styles.appliedBadge} testID={`${testIDPrefix}-applied-badge`}>
              {tr('advisor.chat.appliedBadge')}
            </Text>
            {onUndo ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={tr('advisor.chat.undoAria')}
                disabled={isBusy}
                onPress={() => void handleUndo()}
                style={styles.undoButton}
                testID={`${testIDPrefix}-undo-btn`}
              >
                <Text style={styles.undoButtonText}>{tr('advisor.chat.undoButton')}</Text>
              </Pressable>
            ) : null}
          </View>
        ) : (
          <Button
            variant="tinte"
            onPress={() => void handleApply()}
            disabled={isBusy}
            testID={`${testIDPrefix}-apply-btn`}
          >
            {action.status === 'undone'
              ? tr('advisor.chat.applyAgain')
              : tr('advisor.chat.applyNow')}
          </Button>
        )}

        {onDismiss && action.status === 'pending' ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={tr('advisor.chat.dismissAria')}
            disabled={isBusy}
            onPress={() => void handleDismiss()}
            style={styles.inspectMaskBtn}
            testID={`${testIDPrefix}-dismiss-btn`}
          >
            <Text style={styles.inspectMaskText}>{tr('advisor.chat.dismissButton')}</Text>
          </Pressable>
        ) : null}

        {onInspectMask ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => onInspectMask(action.screen, action.field)}
            style={styles.inspectMaskBtn}
            testID={`${testIDPrefix}-inspect-mask-btn`}
          >
            <Text style={styles.inspectMaskText}>{tr('advisor.chat.inspectMask')}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  )
}

/**
 * A scanned Lohnsteuerbescheinigung stages several fields at once (meta.actions). The chat
 * shows what was read and how sure it is; taking the values over happens in the LStB mask,
 * where yellow fields need a single confirmation and conflicts are shown (ADR-0008).
 */
export function ScannedCertificateCardView({
  actions,
  drafts: { onInspectMask },
  styles,
}: {
  readonly actions: readonly AdvisorActionProposal[]
  readonly drafts: Pick<AdvisorChatDrafts, 'onInspectMask'>
  readonly styles: ReturnType<typeof makeStyles>
}) {
  const { t: tr } = useTranslation(APP_NS)
  const pending = actions.filter((a) => a.status === 'pending')
  const allApplied = pending.length === 0
  // A value is recorded already (ADR-0092): the mask asks „zusätzlich oder ersetzen?“; the card shows what was read.
  const combined = actions.some((a) => a.combination !== undefined)
  return (
    <View style={styles.actionCard} testID="advisor-lstb-scan-card">
      <Text style={styles.actionLabel}>{tr('advisor.chat.lstbScan.title')}</Text>
      {combined && !allApplied ? (
        <Text style={styles.actionReason} testID="advisor-lstb-scan-kombination">
          {tr('belegZuordnung.kombination')}
        </Text>
      ) : null}
      {actions.filter((a) => a.combination !== 'add').map((a) => (
        <View key={a.actionId} style={styles.actionHeader} testID={`advisor-lstb-scan-row-${a.field}`}>
          <Text style={styles.actionReason}>
            {a.label}: {a.newValue === '' ? tr('advisor.chat.lstbScan.notRead') : formatEuro(Number(a.newValue))}
          </Text>
          <Text
            style={a.confidenceStatus === 'pruefen' ? styles.pauschbetragBadge : styles.actionDeltaBadge}
            testID={`advisor-lstb-scan-status-${a.field}`}
          >
            {a.confidenceStatus === 'pruefen'
              ? tr('advisor.chat.lstbScan.check')
              : tr('advisor.chat.lstbScan.ok')}
          </Text>
        </View>
      ))}
      {allApplied ? (
        <Text style={styles.actionReason} testID="advisor-lstb-scan-applied">
          {tr('advisor.chat.lstbScan.applied')}
        </Text>
      ) : onInspectMask ? (
        <Button onPress={() => onInspectMask('lstb')} testID="advisor-lstb-scan-review">
          {tr('advisor.chat.lstbScan.review')}
        </Button>
      ) : null}
    </View>
  )
}

export function TwoPathsCardView({
  twoPaths,
  drafts,
  onSelectSource,
  styles,
}: {
  readonly twoPaths: AdvisorTwoPathsProposal
  readonly drafts: AdvisorChatDrafts
  readonly onSelectSource: (source: AdvisorLegalSource) => void
  readonly styles: ReturnType<typeof makeStyles>
}) {
  // The two paths are offered as a choice: they carry no discard of their own.
  const pathDrafts = { ...drafts, onDismissAction: undefined }
  return (
    <View style={styles.twoPathsContainer} testID="advisor-two-paths-card">
      <Text style={styles.twoPathsTitle}>{twoPaths.title}</Text>
      <ActionProposalCardView
        action={twoPaths.safePath}
        drafts={pathDrafts}
        receiptLinked={drafts.receiptLinkedActionIds?.has(twoPaths.safePath.actionId)}
        onSelectSource={onSelectSource}
        styles={styles}
        testIDPrefix="advisor-path-safe"
      />
      <View style={styles.maxPathWrapper}>
        <Text style={styles.evidenceHintText}>{twoPaths.maxPath.evidenceHint}</Text>
        <ActionProposalCardView
          action={twoPaths.maxPath}
          drafts={pathDrafts}
          receiptLinked={drafts.receiptLinkedActionIds?.has(twoPaths.maxPath.actionId)}
          onSelectSource={onSelectSource}
          styles={styles}
          testIDPrefix="advisor-path-max"
        />
      </View>
    </View>
  )
}

/** The field's own name from the catalogue, with the form line it lands on; the form line alone when there is no name. */
function companionLabel(screen: Screen, field: string): string {
  const line = formLineForField(screen, field).label
  const label = fieldLabel(screen, field)
  return label === null ? line : `${label} (${line})`
}


function ProposalEffect({ action, styles, testIDPrefix }: Pick<FieldProposalCardProps, 'action' | 'styles' | 'testIDPrefix'>) {
  const { t: tr } = useTranslation(APP_NS)
  const showPauschbetrag = isWithinEmployeeAllowance(action)
  return (
    <View style={styles.actionHeader}>
      <Text style={styles.actionLabel}>{action.label}</Text>
      {action.effect === 'not-computable' ? (
        <Text style={styles.pauschbetragBadge} testID={`${testIDPrefix}-effect-open`}>
          {tr('advisor.chat.effectOpen')}
        </Text>
      ) : action.effect === 'computed' && action.deltaEur < 0 ? (
        <Text style={styles.pauschbetragBadge} testID={`${testIDPrefix}-delta-negative`}>
          {tr('advisor.chat.taxEffectNegative', { amount: formatEuro(Math.abs(action.deltaEur)) })}
        </Text>
      ) : action.effect === 'computed' && action.deltaEur === 0 ? (
        <Text style={styles.pauschbetragBadge} testID={`${testIDPrefix}-effect-none`}>
          {tr('advisor.chat.effectNone')}
        </Text>
      ) : action.deltaEur > 0 ? (
        <Text style={styles.actionDeltaBadge} testID={`${testIDPrefix}-delta`}>
          {tr('advisor.chat.taxEffect', {
            amount: formatEuro(action.deltaEur),
          })}
        </Text>
      ) : showPauschbetrag ? (
        <Text style={styles.pauschbetragBadge} testID={`${testIDPrefix}-pauschbetrag-badge`}>
          {tr('advisor.chat.pauschbetragBadge')}
        </Text>
      ) : null}
    </View>
  )
}
