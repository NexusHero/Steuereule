import { useState } from 'react'
import { advisorControllerPreviewBatch } from '@steuereule/api-client'
import { Pressable, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, Card, useTheme } from '@steuereule/ui'
import { formatEuro, isWithinEmployeeAllowance } from '@steuereule/core'
import { StrokeIcon } from '../../icons/StrokeIcon'
import { APP_NS } from '../../i18n/resources'
import { formLineForField } from '../../documents/formLineMapping'
import type { makeStyles } from './OwlModeScreen.styles'
import type { OwlModeScreenState } from './useOwlModeScreen'
import { draftDiffText } from './OwlModeHelpers'

function JointPreview({ year, ids }: { readonly year: number; readonly ids: string[] }) {
  const { t: tr } = useTranslation(APP_NS)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState('')
  async function preview() {
    setBusy(true)
    setResult('')
    try {
      const { data } = await advisorControllerPreviewBatch(year, { drafts: ids.map((actionId) => ({ actionId })) })
      if (data.kind !== 'computed' || data.from == null || data.to == null) {
        setResult(tr('eule.workspace.previewOpen'))
      } else {
        const amount = data.from === data.to ? formatEuro(data.from) : `${formatEuro(data.from)} – ${formatEuro(data.to)}`
        setResult(tr('eule.workspace.previewResult', { amount, year }))
      }
    } catch {
      setResult(tr('eule.workspace.previewOpen'))
    } finally {
      setBusy(false)
    }
  }
  return (
    <View>
      <Button variant="ghost" disabled={busy} onPress={() => void preview()}>{tr('eule.workspace.previewBatch')}</Button>
      {result ? <Text accessibilityLiveRegion="polite">{result}</Text> : null}
    </View>
  )
}

interface OwlModeDraftsProps {
  readonly owl: OwlModeScreenState
  readonly styles: ReturnType<typeof makeStyles>
}

/** The workbench's drafts: the prepared changes to apply, and the log of those applied. */
export function OwlModeDrafts({ owl, styles }: OwlModeDraftsProps) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const { bridge, pendingDrafts, selectedDrafts, toggleDraft, appliedDrafts, alternativeGroups, alternativeIds, handleApplyAction, handleUndoAction, handleInspectMask, handleBatchApply } = owl
  const needsReview = pendingDrafts.length > 1 && pendingDrafts.some((d) => d.confidenceStatus === 'pruefen')
  const canSelect = pendingDrafts.length > 1 && alternativeGroups.length === 0 && !needsReview
  const ids = selectedDrafts.map((draft) => draft.actionId)
  return (
    <>
      {pendingDrafts.length > 0 ? (
        <Card style={styles.draftStageCard} testID="eule-draft-stage">
          <Text style={styles.draftSectionTitle}>
            {tr('eule.workspace.draftStageTitle', {
              count: pendingDrafts.length,
            })}
          </Text>
          {owl.requiresReview.length ? (
            <Text style={styles.help} testID="eule-review-count">
              {tr('eule.workspace.reviewCount', { offen: owl.requiresReview.length, alle: pendingDrafts.length })}
            </Text>
          ) : null}
          <View style={styles.draftList}>
            {pendingDrafts.map((draft) => {
              const isReceipt = bridge?.receiptLinkedActionIds.has(draft.actionId) ?? false
              const selected = ids.includes(draft.actionId)
              const isZeroPauschbetrag = isWithinEmployeeAllowance(draft)
              return (
                <View key={draft.actionId} style={styles.draftRowCard} testID={`draft-card-${draft.actionId}`}>
                  {canSelect ? (
                    <Pressable
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: selected }}
                      aria-checked={selected}
                      accessibilityLabel={draft.label}
                      disabled={bridge?.batchApplying || !!owl.selectionConflict}
                      onPress={() => toggleDraft(draft.actionId)}
                      testID={`draft-select-${draft.actionId}`}
                      style={styles.draftSelection}
                    >
                      <View style={[styles.draftCheckbox, selected && styles.draftChecked]} aria-hidden={true}>
                        {selected ? <StrokeIcon name="check" size={16} strokeWidth={2.5} color={t.color.grund} /> : null}
                      </View>
                      <Text style={styles.help}>{tr(selected ? 'eule.workspace.inSelection' : 'eule.workspace.notSelected')}</Text>
                    </Pressable>
                  ) : null}
                  <View style={styles.draftTopRow}>
                    <Text style={styles.draftTitle}>{draft.label}</Text>
                    {draft.effect !== 'not-computable' && draft.deltaEur > 0 ? (
                      <Text style={styles.draftDelta}>{`+${formatEuro(draft.deltaEur)}`}</Text>
                    ) : draft.effect === 'not-computable' ? (
                      <Text style={styles.draftMutedBadge} testID={`draft-effect-open-${draft.actionId}`}>
                        {tr('advisor.chat.effectOpen')}
                      </Text>
                    ) : isZeroPauschbetrag ? (
                      <Text style={styles.draftMutedBadge}>
                        {tr('eule.workspace.pauschbetragBadge')}
                      </Text>
                    ) : (
                      <Text style={styles.draftMutedBadge}>{draft.deltaEur < 0 ? formatEuro(draft.deltaEur) : tr('advisor.chat.effectNone')}</Text>
                    )}
                  </View>
                  <Text style={styles.draftProvenance}>
                    {isReceipt
                      ? tr('eule.workspace.provenanceReceiptOwl')
                      : tr('eule.workspace.provenanceOwlDraft')}
                  </Text>
                  <Text style={styles.draftProvenance} testID={`draft-form-line-${draft.actionId}`}>
                    {formLineForField(draft.screen, draft.field).label}
                  </Text>
                  {draft.confidenceStatus === 'pruefen' ? (
                    <Text style={styles.draftMutedBadge}>{tr('eule.workspace.reviewValue')}</Text>
                  ) : null}
                  <Text style={styles.draftDiff}>
                    {draftDiffText(draft, tr('advisor.chat.notRecorded'))}
                  </Text>
                  {alternativeIds.has(draft.actionId) || needsReview ? (
                    <Button
                      variant="ghost"
                      onPress={() => void handleApplyAction(draft.actionId)}
                      disabled={bridge?.batchApplying ?? false}
                      testID={alternativeIds.has(draft.actionId) ? `draft-choose-${draft.actionId}` : `draft-review-${draft.actionId}`}
                    >
                      {tr(alternativeIds.has(draft.actionId) ? 'eule.workspace.chooseAlternative' : 'eule.workspace.applyOne')}
                    </Button>
                  ) : null}
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => handleInspectMask(draft.screen, draft.field)}
                    style={styles.inspectMaskLink}
                    testID={`draft-inspect-${draft.actionId}`}
                  >
                    <Text style={styles.inspectMaskLinkText}>
                      {tr('eule.workspace.inspectMask')}
                    </Text>
                  </Pressable>
                </View>
              )
            })}
          </View>
          {pendingDrafts.length > 1 ? (
            <Text style={styles.help}>{tr(needsReview ? 'eule.workspace.checkSingle' : 'eule.workspace.checkBatch')}</Text>
          ) : null}
          {bridge && canSelect && ids.length > 0 ? (
            <JointPreview key={JSON.stringify([bridge.taxYear, ...ids])} year={bridge.taxYear} ids={ids} />
          ) : null}
          {pendingDrafts.some((d) => d.combination !== undefined) ? (
            <Text style={styles.help} testID="eule-kombination-hinweis">
              {tr('belegZuordnung.kombination')}
            </Text>
          ) : null}
          {alternativeGroups.length > 0 ? (
            <Text style={styles.help} testID="eule-batch-alternatives-hint">
              {tr('eule.workspace.alternativesHint')}
            </Text>
          ) : null}
          <Button
            // Quiet on purpose: the conversation is the stage, the same drafts have their own button there.
            variant="ghost"
            onPress={() => void handleBatchApply(false)}
            disabled={ids.length === 0 || (bridge?.batchApplying ?? false) || alternativeGroups.length > 0 || needsReview}
            testID="eule-batch-apply-btn"
          >
            {bridge?.batchApplying
              ? tr('eule.workspace.applying')
              : ids.length !== pendingDrafts.length
                ? tr('eule.workspace.applySelected', { count: ids.length })
                : pendingDrafts.length === 1
                ? tr('eule.workspace.applyOne')
                : tr('eule.workspace.applyAll', {
                    count: pendingDrafts.length,
                  })}
          </Button>
        </Card>
      ) : null}

      {appliedDrafts.length > 0 ? (
        <Card style={styles.draftStageCard} testID="eule-applied-stage">
          <Text style={styles.draftSectionTitle}>
            {tr('eule.workspace.appliedLogTitle', { count: appliedDrafts.length })}
          </Text>
          <View style={styles.draftList}>
            {appliedDrafts.map((draft) => (
              <View key={draft.actionId} style={styles.draftRowCard} testID={`applied-card-${draft.actionId}`}>
                <View style={styles.draftTopRow}>
                  <Text style={styles.draftTitle}>{draft.label}</Text>
                  <Text style={styles.draftDelta} testID={`applied-status-${draft.actionId}`}>
                    {tr('eule.workspace.appliedBadge')}
                  </Text>
                </View>
                <Text style={styles.draftProvenance} testID={`applied-form-line-${draft.actionId}`}>
                  {formLineForField(draft.screen, draft.field).label}
                </Text>
                <Text style={styles.draftDiff}>
                  {draftDiffText(draft, tr('advisor.chat.notRecorded'))}
                </Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: t.space.s1 }}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => handleInspectMask(draft.screen, draft.field)}
                    style={styles.inspectMaskLink}
                    testID={`applied-inspect-${draft.actionId}`}
                  >
                    <Text style={styles.inspectMaskLinkText}>
                      {tr('eule.workspace.inspectMask')}
                    </Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => void handleUndoAction(draft.actionId)}
                    testID={`applied-undo-${draft.actionId}`}
                  >
                    <Text style={styles.draftMutedBadge}>{tr('eule.workspace.undo')}</Text>
                  </Pressable>
                </View>
              </View>
            ))}
          </View>
        </Card>
      ) : null}
    </>
  )
}
