import { AssumptionModels } from '../shared/AssumptionModels'
import { DecisionEntry } from '../../documents/DecisionEntry'
import { ChatHouseholdSetup } from './ChatHouseholdSetup'
import { hasHouseholdFacts } from './chatGuidance'
import { useState } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { AiChip, useTheme } from '@steuereule/ui'
import { modelCompanyList } from '@steuereule/core'
import { deviceDictationEngine } from '../../lib/dictation/engine'
import { SummaryDivider } from '../../chat/ContextRing'
import { OwlMark } from '../../marks/OwlMark'
import { Icon } from '../../icons/Icon'
import { useStickToBottom } from '../../chat/useStickToBottom'
import { APP_NS } from '../../i18n/resources'
import { makeStyles } from '../../chat/AdvisorChatPanel.styles'
import type { AdvisorChatLiveStream, AdvisorChatPanelProps } from '../../chat/AdvisorChat.types'
import { liveStream } from '../../chat/AdvisorChatHelpers'
import { useAdvisorChat } from '../../chat/useAdvisorChat'
import { AdvisorChatMessage } from '../../chat/AdvisorChatMessage'
import { AdvisorChatLiveTurn } from '../../chat/AdvisorChatLiveTurn'
import { AdvisorChatQuickChips, guidedStart } from '../../chat/AdvisorChatQuickChips'
import { AdvisorChatReceiptNotice, AdvisorChatReceiptPanel } from '../../chat/AdvisorChatReceiptPanel'
import { AdvisorChatLawSource } from '../../chat/AdvisorChatLawSource'
import { AdvisorChatComposer } from '../../chat/AdvisorChatComposer'
export { makeStyles } from '../../chat/AdvisorChatPanel.styles'
export type {
  AdvisorChatDrafts,
  AdvisorChatModel,
  AdvisorChatOpening,
  AdvisorChatPanelProps,
  ChatSendOptions,
} from '../../chat/AdvisorChat.types'
export { CHAT_COLUMN_MAX_WIDTH, sendOptionsToDto } from '../../chat/AdvisorChatHelpers'

function useHouseholdPrompt(householdContext: AdvisorChatPanelProps['householdContext'], text: string, styles: ReturnType<typeof makeStyles>, emptyPage: boolean, offer: AdvisorChatPanelProps['householdOffer']) {
  const { t: tr } = useTranslation(APP_NS)
  const [checked, setChecked] = useState<{ key: string; remind: boolean } | null>(null)
  const scope = householdContext && JSON.stringify([householdContext.year, householdContext.conversation])
  const joint = householdContext && hasHouseholdFacts(text)
  const ask = !!joint && checked?.key !== scope
  const household = ask && scope ? (
    <ChatHouseholdSetup key={scope} taxYear={householdContext.year} onReturn={remind => setChecked({ key: scope, remind })} />
  ) : joint && checked?.remind ? (
    <Text style={styles.streamStepText} accessibilityLiveRegion="polite" testID="chat-haushalt-bereit">{tr('advisor.chat.householdReady')}</Text>
  ) : null

  return {
    ask,
    byInput: emptyPage ? household : null,
    below: emptyPage ? null : household,
    offer: scope && (ask || checked?.key === scope) ? null : offer,
  }
}

/** A provider failure already explains the local rules next to the affected answer. */
function needsRulesNotice(stream: AdvisorChatLiveStream, messages: AdvisorChatPanelProps['messages']) {
  const last = messages.at(-1)
  return stream.basisMode && !stream.isSending && last?.role === 'assistant' && !last.meta?.modelFailure
}

export function AdvisorChatPanel({
  model = {},
  stream: streamProp,
  drafts = {},
  receipts = {},
  greeting,
  householdSetup,
  householdContext,
  householdOffer,
  messages: allMessages,
  quickChips = [],
  situationChip,
  footnote,
  opening,
  context,
  onSummarize,
  onSendMessage,
  dictationEngine = deviceDictationEngine,
  onOpenConversation,
  overlay,
  compact = false,
  variant = 'panel',
}: AdvisorChatPanelProps) {
  const pageScroll = useStickToBottom()
  const theme = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const styles = makeStyles(theme)
  const stream = liveStream(streamProp)
  const { chatError } = stream
  const { onAttachReceipt, onAttachReceiptFile } = receipts
  const chat = useAdvisorChat({
    model,
    allMessages,
    stream,
    receipts,
    dictationEngine,
    onSendMessage,
  })
  const { messages, isEmpty, receiptOpen, selectedSource, setSelectedSource } = chat

  const preflight = useHouseholdPrompt(householdContext, chat.inputText, styles, isEmpty && variant === 'page', householdOffer)

  const header = (
    <>
      <View style={styles.chatHeader}>
        <AiChip style={styles.sender} testID="eule-sender-chat">
          {tr('advisor.chat.sender')}
        </AiChip>
        <Text style={styles.heading}>{tr('advisor.chat.heading')}</Text>
        <Text style={styles.help}>
          {greeting ??
            tr('advisor.chat.help')}
        </Text>
      </View>
    </>
  )

  // The page variant greets an empty chat with the owl; once there is a conversation it needs no header.
  // The chat itself is the explanation: no help text, just the question and the input under it.
  const pageIntro = preflight.byInput ? null : (
    <View style={styles.emptyState} testID="advisor-empty-state">
      <OwlMark variant="tinte" size={56} />
      <Text style={styles.emptyTitle} role="heading" aria-level={2}>
        {tr('advisor.chat.emptyTitle')}
      </Text>
    </View>
  )
  // A blocked first message needs the household decision right after the input.
  // Extra starting prompts can otherwise push both choices above a phone viewport.
  const quickChipRow = preflight.byInput ?? <AdvisorChatQuickChips chat={chat} quickChips={quickChips} opening={opening} variant={variant} styles={styles} />

  // Said before the first message leaves (WEB-25): who receives it and what is removed first.
  const privacyNotice = isEmpty ? (
    <Text style={styles.streamStepText} testID="advisor-privacy-notice">
      {tr('advisor.chat.privacyNotice', { providers: modelCompanyList() })}
    </Text>
  ) : null

  const body = (
    <>
      {householdContext && <>
        <AssumptionModels year={householdContext.year} />
        <DecisionEntry year={householdContext.year} />
      </>}
      {privacyNotice}
      {/* On the page the quick starts sit under the centred input of an empty chat. */}
      {variant === 'page' ? null : quickChipRow}

      {/* Conversation History */}
      <View style={styles.messagesList}>
        {messages.flatMap((msg, index) => [
          <AdvisorChatMessage key={msg.id} msg={msg} index={index} chat={chat} drafts={drafts} model={model} stream={stream} styles={styles} />,
          // The summarised part ends here; everything above stays readable (#481).
          context?.summarizedUntilMessageId === msg.id ? <SummaryDivider key="summary-divider" summary={context.summary} /> : null,
        ])}

        <AdvisorChatLiveTurn chat={chat} stream={stream} styles={styles} />
      </View>

      {preflight.below}
      {preflight.offer}
      {householdSetup}
      {needsRulesNotice(stream, messages) ? (
        <Text style={styles.streamStepText} testID="advisor-basis-mode">
          {tr('advisor.chat.basisMode')}
        </Text>
      ) : null}

      {chatError ? (
        <View style={styles.errorBox} role="alert" testID="advisor-chat-error">
          <Text style={styles.errorText}>{chatError}</Text>
        </View>
      ) : null}
      {(onAttachReceipt || onAttachReceiptFile) && receiptOpen ? (
        <AdvisorChatReceiptPanel chat={chat} receipts={receipts} styles={styles} />
      ) : null}

      <AdvisorChatReceiptNotice receipts={receipts} styles={styles} />

      {/* Interactive Law Source Popover / Modal */}
      {selectedSource ? <AdvisorChatLawSource source={selectedSource} household={householdContext} onClose={() => setSelectedSource(null)} styles={styles} /> : null}
    </>
  )

  const composer = (
    <AdvisorChatComposer
      sendBlocked={preflight.ask}
      simpleStart={preflight.ask || (guidedStart(variant, isEmpty, opening) && !chat.chipsExpanded)}
      chat={chat}
      model={model}
      stream={stream}
      receipts={receipts}
      situationChip={situationChip}
      context={context}
      onSummarize={onSummarize}
      onOpenConversation={onOpenConversation}
      compact={compact}
      dictationEngine={dictationEngine}
      styles={styles}
    />
  )

  if (variant === 'page') {
    // The conversation scrolls, the composer stays put: the chat owns the window (#476 decision 1).
    return (
      <View style={styles.pageRoot} testID="advisor-chat-panel">
        <ScrollView {...pageScroll} style={styles.pageScroll} contentContainerStyle={[styles.pageScrollContent, isEmpty && styles.pageScrollEmpty]} testID="advisor-chat-scroll">
          <View style={[styles.pageColumn, isEmpty && styles.emptyColumn]}>
            {isEmpty && <>
              {pageIntro}
              <View style={styles.emptyComposer} testID="advisor-chat-composer-dock">
                {composer}
              </View>
              {quickChipRow}
            </>}
            {/* Keep the review mounted when the first reply arrives during a decision. */}
            {body}
          </View>
        </ScrollView>
        {isEmpty ? null : (
          <View style={styles.pageComposerDock} testID="advisor-chat-composer-dock">
            <View style={styles.pageColumn}>{composer}</View>
          </View>
        )}
        {footnote ? <LegalFootnote text={footnote} styles={styles} /> : null}
        {overlay}
      </View>
    )
  }

  return (
    <View style={styles.container} testID="advisor-chat-panel">
      {header}
      {body}
      {composer}
    </View>
  )
}

/** The legal status under the chat: one small mark with its word, the sentence folds out on a tap. */
function LegalFootnote({ text, styles }: { readonly text: string; readonly styles: ReturnType<typeof makeStyles> }) {
  const { t: tr } = useTranslation(APP_NS)
  const [open, setOpen] = useState(false)
  return (
    <>
      <Pressable accessibilityRole="button" aria-expanded={open} onPress={() => setOpen((v) => !v)} hitSlop={8} style={styles.legalToggle} testID="eule-legal-status-toggle">
        <Icon name="info" size={14} />
        <Text style={styles.legalToggleText}>{tr('advisor.chat.legalToggle')}</Text>
      </Pressable>
      {open ? (
        <Text style={styles.footnote} testID="eule-legal-status">
          {text}
        </Text>
      ) : null}
    </>
  )
}
