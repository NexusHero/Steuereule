import { chatGuidance } from './chatGuidance'
import { runningTaxYear } from '../../config/taxYear'
import { ChatYearStatus } from './ChatYearStatus'
import { DocumentReview } from './DocumentReview'
import { BusinessLink } from '../../chat/BusinessLink'
import { useState } from 'react'
import { Pressable, Text } from 'react-native'
import { useTranslation } from 'react-i18next'
import { LEGAL_STATUS_DATE } from '@steuereule/core'
import { APP_NS } from '../../i18n/resources'
import { ChatDocumentAssignment } from './ChatDocumentAssignment'
import { ChatReceiptResults } from './ChatReceiptResults'
import { ChatHouseholdSetup } from './ChatHouseholdSetup'
import { AdvisorChatPanel } from './AdvisorChatPanel'
import { SituationChip } from './chat/SituationChip'
import { StoredReceiptPicker } from './chat/StoredReceiptPicker'
import { useOptionalSwitchToTab } from '../../routing/ShellState'
import type { makeStyles } from './OwlModeScreen.styles'
import type { OwlModeScreenProps } from './OwlModeScreen.types'
import type { OwlModeScreenState } from './useOwlModeScreen'
import { formatLegalDate, situationWith } from './OwlModeHelpers'
import { ConversationMode } from './conversation/ConversationMode'
import { hearOnServer } from './conversation/useConversation'
import { canConverseHere, deviceMicrophone } from '../../lib/conversation/microphoneDevice'
import { useOwlVoice } from '../../lib/readAloud/useOwlVoice'

type OwlModeChatProps = Pick<
  OwlModeScreenProps,
  | 'model'
  | 'drafts'
  | 'opening'
  | 'situation'
  | 'onSaveSituation'
  | 'showHomeOffice'
  | 'context'
  | 'onSummarize'
> & {
  readonly owl: OwlModeScreenState
  readonly compact: boolean
  readonly switchToTab: ReturnType<typeof useOptionalSwitchToTab>
  readonly styles: ReturnType<typeof makeStyles>
}

/** The chat of the owl screen, wired to the bridge's answer, receipts and drafts. */
export function OwlModeChat({
  owl,
  compact,
  switchToTab,
  styles,
  model,
  drafts,
  opening,
  situation,
  onSaveSituation,
  showHomeOffice,
  context,
  onSummarize,
}: OwlModeChatProps) {
  const { t: tr, i18n } = useTranslation(APP_NS)
  const { models, chatModel, onPickModel } = model ?? {}
  const {
    bridge,
    displayedMessages,
    hasSituationDialog,
    setSituationOpen,
    effectiveSending,
    handleSendChat,
    handleApplyAction,
    handleUndoAction,
    handleDismissAction,
    handleInspectMask,
    handleAttachReceipt,
  } = owl
  // A spoken conversation needs the owl's voice from the server and a device that can record (ADR-0115).
  const voice = useOwlVoice()
  const [conversationOpen, setConversationOpen] = useState(false)
  const canConverse = voice !== null && canConverseHere()
  const lastAnswer = displayedMessages.filter((message) => message.role === 'assistant').at(-1)
  // The message of the running turn is known before it is stored: its masking shows while the owl still thinks.
  const lastSaid = bridge?.pendingUserMessage ?? displayedMessages.filter((message) => message.role === 'user').at(-1)
  const latest = displayedMessages.at(-1)
  const guidance = chatGuidance(lastSaid?.content ?? '', latest?.role === 'assistant' ? latest.meta : undefined, bridge?.taxYear)
  const chatReceipts = (): NonNullable<React.ComponentProps<typeof AdvisorChatPanel>['receipts']> => {
    return {
          onAttachReceipt: handleAttachReceipt,
          // The promise is handed on: the chat reads several files one after another and has to know when one is done.
          onAttachReceiptFile: bridge ? async (file) => void (await bridge.captureReceiptFile(file)) : undefined,
          receiptProgress: bridge?.receiptPhase ? tr(`advisor.chat.receiptProgress.${bridge.receiptPhase}`) : null,
          receiptNotice: bridge?.receiptNotice ?? null,
          receiptQueuePaused: bridge?.documentQuestion != null,
          onReceiptBatchStart: bridge?.startReceiptBatch,
          receiptResults:
            bridge && bridge.receiptResults.length > 0 ? (
              <ChatReceiptResults results={bridge.receiptResults} openYear={bridge.taxYear} onSwitchYear={bridge.switchTaxYear} onClose={bridge.clearReceiptResults} />
            ) : undefined,
          receiptAssignment:
            bridge && (bridge.documentQuestion !== null || bridge.documentHolder !== null || bridge.lastParsedReceipt !== null) ? (
              <>
                {bridge.documentQuestion !== null || bridge.documentHolder !== null ? <ChatDocumentAssignment bridge={bridge} /> : null}
                {/* The way back from the chat to the document: its original lies in the Belege tab. */}
                {bridge.lastParsedReceipt !== null && switchToTab ? (
                  <Pressable accessibilityRole="button" onPress={() => switchToTab('Receipts')} testID="eule-receipt-result-belege">
                    <Text style={styles.help}>{tr('eule.workspace.receiptInInbox')}</Text>
                  </Pressable>
                ) : null}
              </>
            ) : undefined,
          receiptSources: bridge ? (
            <StoredReceiptPicker
              onRead={bridge.readStoredReceipt}
              disabled={bridge.parsingReceipt}
              {...(switchToTab ? { onOpenReceipts: () => switchToTab('Receipts') } : {})}
            />
          ) : undefined,
          isParsingReceipt: bridge?.parsingReceipt,
    }
  }
  const chatStream = (): NonNullable<React.ComponentProps<typeof AdvisorChatPanel>['stream']> => {
    return {
          isSending: effectiveSending,
          streamSteps: bridge?.streamSteps,
          streamedText: bridge?.streamedText,
          streamedReasoning: bridge?.streamedReasoning,
          pendingUserMessage: bridge?.pendingUserMessage,
          reconnecting: bridge?.reconnecting,
          chatError: bridge?.chatError,
          basisMode: bridge?.basisMode,
          onStop: bridge?.stopStreaming,
          abortedTurn: bridge?.abortedTurn,
          plan: bridge?.plan,
    }
  }
  function householdProps() {
    return {
      householdContext: bridge?.isAuthenticated ? { year: bridge.taxYear, conversation: bridge.conversationId } : undefined,
      householdOffer: bridge && lastSaid && !effectiveSending && guidance.household ? <ChatHouseholdSetup key={bridge.taxYear} taxYear={bridge.taxYear} /> : null,
    }
  }
  function renderChatGuidance() {
    return (
      <>
        {bridge && switchToTab && bridge.taxYear < runningTaxYear() && displayedMessages.length === 0 ? (
          <ChatYearStatus year={bridge.taxYear} open={() => switchToTab('History')} />
        ) : null}
        {effectiveSending && lastSaid?.content.includes('?') ? (
          <Text style={styles.help} testID="chat-question-pending" accessibilityLiveRegion="polite">{tr('eule.frageOffen')}</Text>
        ) : null}
        {bridge && lastSaid && !effectiveSending ? (
          <>
            {guidance.business ? <BusinessLink year={bridge.taxYear} /> : null}
            {guidance.documents
              ? <DocumentReview key={bridge.taxYear} year={bridge.taxYear} /> : null}
          </>
        ) : null}
        {owl.requiresReview.length > 0 && !effectiveSending ? (
          <Pressable testID="chat-review-count" accessibilityRole="button" onPress={() => owl.setPanelChoice('open')}>
            <Text style={styles.help}>{tr('eule.workspace.reviewCount', { offen: owl.requiresReview.length, alle: owl.pendingDrafts.length })}</Text>
          </Pressable>
        ) : null}
      </>
    )
  }

  return (
    <AdvisorChatPanel
      onOpenConversation={canConverse ? () => setConversationOpen(true) : undefined}
      overlay={
        conversationOpen && voice !== null ? (
          <ConversationMode
            deps={{ microphone: deviceMicrophone, hear: hearOnServer, voice, send: (text) => handleSendChat(text, { spoken: true }), stopAnswer: bridge?.stopStreaming, language: i18n.language }}
            answer={{ text: effectiveSending ? (bridge?.streamedText ?? '') : (lastAnswer?.content ?? ''), running: effectiveSending, answerId: lastAnswer?.id ?? null }}
            said={lastSaid ? { text: lastSaid.content, masked: lastSaid.meta?.masked } : null}
            onClose={() => setConversationOpen(false)}
          />
        ) : undefined
      }
      model={{ models, chatModel, onPickModel: onPickModel ? (picked) => void onPickModel(picked) : undefined }}
      messages={displayedMessages}
      {...householdProps()}
      householdSetup={renderChatGuidance()}
      opening={opening}
      situationChip={hasSituationDialog ? <SituationChip text={situation ?? ''} onPress={() => setSituationOpen(true)} /> : undefined}
      footnote={tr('eule.workspace.topbar.legalStatus', { date: formatLegalDate(LEGAL_STATUS_DATE, i18n.language) })}
      quickChips={[
        // The first four show on an empty chat; the rest wait behind "Mehr …".
        { label: tr('advisor.chat.forgottenChip'), testID: 'advisor-chip-vergessen', quickAction: 'forgotten_check' },
        { label: tr('advisor.chat.assessmentChip'), testID: 'advisor-chip-bescheid', quickAction: 'assessment_check' },
        ...(showHomeOffice ? [{ label: tr('advisor.chat.homeOfficeChip'), testID: 'advisor-chip-homeoffice' }] : []),
        { label: tr('advisor.chat.finalReviewChip'), testID: 'advisor-chip-endpruefung' },
        { label: tr('advisor.chat.savingsPlanChip'), testID: 'advisor-chip-sparplan', quickAction: 'savings_plan' },
        { label: tr('advisor.chat.trainingChip'), testID: 'advisor-chip-fortbildung' },
        { label: tr('advisor.chat.donationsChip'), testID: 'advisor-chip-spenden' },
      ]}
      context={context}
      onSummarize={onSummarize}
      variant="page"
      onSendMessage={handleSendChat}
      stream={chatStream()}
      drafts={{
        ...drafts,
        onApplyAction: handleApplyAction,
        onUndoAction: handleUndoAction,
        onDismissAction: handleDismissAction,
        onInspectMask: handleInspectMask,
        receiptLinkedActionIds: bridge?.receiptLinkedActionIds,
        onAcceptSituationSuggestion: onSaveSituation ? (text) => onSaveSituation(situationWith(situation, text)) : undefined,
      }}
      receipts={chatReceipts()}
      compact={compact}
    />
  )
}
