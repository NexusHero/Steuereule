import type { AdvisorChatModelRefDto } from '@steuereule/api-client'
import type { AdvisorChatMessageView, OwlCardsDisplay, Profession } from '@steuereule/core'
import type { AdvisorChatDrafts, AdvisorChatModel, AdvisorChatOpening, AdvisorChatPanelProps, ChatSendOptions } from '../../chat/AdvisorChat.types'
import type { ConversationProject, ConversationSearchHit, ConversationSummary } from './chat/ConversationList'
import type { ProjectNote } from '../../chat/ProjectNotes'
import type { ConnectionView } from './chat/ConnectionStatus'

/** The drafts the screen is given; what only the screen knows (the mask, the receipts) it adds itself. */
export type OwlModeScreenDrafts = Pick<
  AdvisorChatDrafts,
  'onApplyAction' | 'onUndoAction' | 'onDismissAction' | 'partnerName' | 'ownName' | 'jointReturn' | 'onRateMessage' | 'onUndoNoteChange'
>

/** The screen waits for the pick to be stored; the chat only needs to hand it on. */
export type OwlModeScreenModel = Omit<AdvisorChatModel, 'onPickModel'> & {
  readonly onPickModel?: ((model: AdvisorChatModelRefDto | null) => Promise<void>) | undefined
}

export interface OwlModeScreenProps {
  readonly onDone?: () => void
  readonly onBack?: () => void
  readonly taxYear?: number
  readonly initialCards?: readonly OwlCardsDisplay[] | undefined
  readonly initialMessages?: readonly AdvisorChatMessageView[] | undefined
  readonly onDismissCard?: ((fingerprint: string) => Promise<void> | void) | undefined
  readonly onAcceptPath?: ((cardId: string, pathIndex: number) => void) | undefined
  readonly optInEnabled?: boolean | undefined
  readonly onToggleOptIn?: ((enabled: boolean) => Promise<void> | void) | undefined
  /** The interview's occupation group; null = not chosen yet, undefined = no picker (not loaded). */
  readonly profession?: Profession | null | undefined
  readonly onChooseProfession?: ((profession: Profession) => Promise<void> | void) | undefined
  /** Resolves `false` when the message did not reach the owl (WEB-14). */
  readonly onSendMessage?: ((text: string, options?: ChatSendOptions) => Promise<boolean | void> | boolean | void) | undefined
  /**
   * What the cards of an answer need from the caller: applying, undoing and refusing a draft
   * (ADR-0073 Nachtrag), whose they are, the rating and the notes. The screen adds what it knows itself.
   */
  readonly drafts?: OwlModeScreenDrafts | undefined
  /** Deletes this year's conversation on the server; rejects when it could not. */
  readonly onClearConversation?: (() => Promise<void>) | undefined
  /** The conversations of this tax year (#481); without them the screen shows no list. */
  readonly conversations?: readonly ConversationSummary[] | undefined
  readonly activeConversationId?: string | null | undefined
  readonly onSelectConversation?: ((id: string) => void) | undefined
  /** Every tax year with its conversations: the years are the projects of the sidebar (#503). */
  readonly projects?: readonly ConversationProject[] | undefined
  readonly onSelectConversationInYear?: ((taxYear: number, id: string) => void) | undefined
  readonly onNewConversation?: (() => Promise<void>) | undefined
  readonly onRenameConversation?: ((id: string, title: string) => Promise<void>) | undefined
  /** The chat models the user may pick (ADR-0096), the one picked and how to pick another; absent hides the picker and Max. */
  readonly model?: OwlModeScreenModel | undefined
  readonly onDeleteConversation?: ((id: string) => Promise<void>) | undefined
  readonly onSearchConversations?: ((query: string) => Promise<readonly ConversationSearchHit[]>) | undefined
  /** How full the context of the open conversation is (#481). */
  readonly showHomeOffice?: boolean
  readonly context?: AdvisorChatPanelProps['context']
  readonly onSummarize?: (() => Promise<void>) | undefined
  /** The status of the connection to the model and the server (#488); without it the top bar shows none. */
  readonly connection?: ConnectionView | undefined
  readonly onRecheckConnection?: (() => Promise<unknown> | void) | undefined
  /** The project notes of this tax year (#481); without them the screen shows no notes. */
  readonly notes?: readonly ProjectNote[] | undefined
  readonly onAddNote?: ((text: string) => Promise<void>) | undefined
  readonly onEditNote?: ((id: string, text: string) => Promise<void>) | undefined
  readonly onDeleteNote?: ((id: string) => Promise<void>) | undefined
  /** The user's own description of the household's situation; the owl reads it in every conversation (#501). */
  readonly situation?: string | undefined
  readonly onSaveSituation?: ((text: string) => Promise<void>) | undefined
  /** How a new conversation starts: the way into the interview, or a link to the last opening (ADR-0067 §11). */
  readonly opening?: AdvisorChatOpening | undefined
  readonly isGuest?: boolean | undefined
  readonly onRegister?: (() => void) | undefined
  readonly onLogin?: (() => void) | undefined
}
