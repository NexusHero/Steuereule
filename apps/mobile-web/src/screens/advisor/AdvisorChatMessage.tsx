import { Pressable, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { AiChip, Card, useTheme } from '@steuereule/ui'
import { StrokeIcon } from '../../icons/StrokeIcon'
import { QUESTIONS, thoughtStepsOf, type AdvisorChatMessageView } from '@steuereule/core'
import { APP_NS } from '../../i18n/resources'
import { MarkdownMessage } from './chat/MarkdownMessage'
import { MaskedNote, MaskedText } from './chat/MaskedText'
import { FeedbackButtons } from './chat/FeedbackButtons'
import { ReadAloudButton } from './chat/ReadAloudButton'
import { ThoughtBlock } from './chat/ThoughtBlock'
import { ModelFailureNotice } from './chat/ModelFailureNotice'
import { PlanChecklist } from './chat/PlanChecklist'
import type { AdvisorChatDrafts, AdvisorChatLiveStream, AdvisorChatModel } from './AdvisorChat.types'
import type { makeStyles } from './AdvisorChatPanel.styles'
import type { AdvisorChatState } from './useAdvisorChat'
import { AdvisorChatAnswerExtras } from './AdvisorChatAnswerExtras'

interface AdvisorChatMessageProps {
  readonly msg: AdvisorChatMessageView
  readonly index: number
  readonly chat: AdvisorChatState
  readonly drafts: AdvisorChatDrafts
  readonly model: AdvisorChatModel
  readonly stream: AdvisorChatLiveStream
  readonly styles: ReturnType<typeof makeStyles>
}

/** One stored message: the user's turn, a stopped or failed answer, or a finished answer. */
export function AdvisorChatMessage({ msg, index, chat, drafts, model, stream, styles }: AdvisorChatMessageProps) {
  const { t: tr } = useTranslation(APP_NS)
  const { messages, lastUserIndex, lastAssistantIndex, canReplace, editingId, startEdit, regenerate, setSelectedSource, copiedId, copyMessage, planAboveLastAnswer, planExpanded, togglePlan } = chat
  const isLast = index === messages.length - 1
  const { onRateMessage } = drafts
  const { plan } = stream

  if (msg.role === 'user') {
    return (
      <View style={styles.userTurn}>
        <View style={styles.userBubble} testID="advisor-user-message">
          <MaskedText text={msg.content} spans={msg.meta?.masked} style={styles.userBubbleText} />
        </View>
        <MaskedNote spans={msg.meta?.masked} style={styles.maskedNote} />
        {index === lastUserIndex && canReplace && editingId === null ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={tr('advisor.chat.editAria')}
            onPress={startEdit}
            style={styles.messageAction}
            testID="advisor-message-edit"
          >
            <Text style={styles.messageActionText}>{tr('advisor.chat.edit')}</Text>
          </Pressable>
        ) : null}
      </View>
    )
  }

  // Translate only quoted interview identifiers in the assistant's answer. User text and wire data stay intact.
  const readable = msg.content.replace(/`(?:interview\.)?([a-z][a-z0-9-]{0,80})(?=`|:|\s*=)/g, (original, id: string) => {
    if (!Object.hasOwn(QUESTIONS, id)) return original
    const label = tr(`strom.thema.${id}`, { defaultValue: '' }) || tr(`katalog.questions.${id}`, { defaultValue: '' })
    return label ? '`' + label : original
  })

  if (msg.status === 'aborted' || msg.status === 'failed') {
    return (
      <Card style={styles.assistantBubble} testID={msg.status === 'aborted' ? 'advisor-message-aborted' : 'advisor-message-failed'}>
        <View style={styles.assistantBubbleHeader}>
          <AiChip>{tr('advisor.chat.sender')}</AiChip>
          <Text style={styles.abortedBadge}>{tr(msg.status === 'aborted' ? 'advisor.chat.aborted' : 'advisor.chat.failed')}</Text>
        </View>
        <ThoughtBlock reasoning={msg.reasoning} steps={thoughtStepsOf(msg.meta)} durationMs={msg.durationMs} />
        {msg.content.length > 0 ? <MarkdownMessage content={readable} onSelectSource={setSelectedSource} /> : null}
        {msg.meta?.modelFailure ? <ModelFailureNotice failure={msg.meta.modelFailure} answeredByRules={false} /> : null}
        {isLast && canReplace ? (
          <Pressable accessibilityRole="button" onPress={regenerate} style={styles.choicePill} testID="advisor-retry">
            <Text style={styles.choicePillText}>{tr('advisor.chat.retry')}</Text>
          </Pressable>
        ) : null}
      </Card>
    )
  }

  const t = useTheme()
  const copied = copiedId === msg.id
  // Copy and read aloud are symbols beside the thumbs; what each does, and that it is done, is in its label.
  const answerActions = (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={tr(copied ? 'advisor.chat.copied' : 'advisor.chat.copyAria')}
        onPress={() => void copyMessage(msg.id, readable)}
        style={styles.messageSymbol}
        testID="advisor-message-copy"
      >
        <StrokeIcon name={copied ? 'check' : 'copy'} size={16} color={copied ? t.color.kiTinte : t.color.tinte2} />
      </Pressable>
      <ReadAloudButton id={msg.id} content={readable} style={styles.messageSymbol} />
      {index === lastAssistantIndex && lastAssistantIndex > lastUserIndex && canReplace ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={tr('advisor.chat.regenerateAria')}
          onPress={regenerate}
          style={styles.messageAction}
          testID="advisor-message-regenerate"
        >
          <Text style={styles.messageActionText}>{tr('advisor.chat.regenerate')}</Text>
        </Pressable>
      ) : null}
    </>
  )

  return (
    <View>
      {planAboveLastAnswer && index === lastAssistantIndex ? <PlanChecklist plan={plan!} expanded={planExpanded} onToggle={togglePlan} /> : null}
      <Card style={styles.assistantBubble} testID="advisor-assistant-message">
        <View style={styles.assistantBubbleHeader}>
          <AiChip>{tr('advisor.chat.sender')}</AiChip>
        </View>
        <ThoughtBlock reasoning={msg.reasoning} steps={thoughtStepsOf(msg.meta)} durationMs={msg.durationMs} />
        <MarkdownMessage content={readable} onSelectSource={setSelectedSource} />

        <AdvisorChatAnswerExtras msg={msg} isLast={isLast} chat={chat} drafts={drafts} model={model} stream={stream} styles={styles} />

        {onRateMessage ? (
          <FeedbackButtons feedback={msg.feedback} onRate={(rating, reason) => onRateMessage(msg.id, rating, reason)} leading={answerActions} />
        ) : (
          <View style={styles.messageActions}>{answerActions}</View>
        )}
        {copiedId === msg.id ? (
          <Text style={styles.srOnly} accessibilityLiveRegion="polite" aria-live="polite">
            {tr('advisor.chat.copied')}
          </Text>
        ) : null}
      </Card>
    </View>
  )
}
