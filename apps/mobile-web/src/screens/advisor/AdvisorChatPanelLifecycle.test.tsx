import { describe, expect, it, vi } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import type { AdvisorActionProposal, AdvisorChatMessageView } from '@steuereule/core'
import { AdvisorChatPanel, type AdvisorChatPanelProps } from './AdvisorChatPanel'
import { renderInApp, renderWithQuery } from '../../../test/test-render'

function renderPanel(props: Partial<AdvisorChatPanelProps>) {
  return renderInApp(<AdvisorChatPanel messages={[]} onSendMessage={vi.fn()} {...props} />)
}

const user = (id: string, content: string): AdvisorChatMessageView => ({ id, role: 'user', content, meta: null, createdAt: '2026-11-11T10:00:00.000Z', status: 'complete' })
const owl = (id: string, content: string, extra: Partial<AdvisorChatMessageView> = {}): AdvisorChatMessageView => ({
  id, role: 'assistant', content, meta: null, createdAt: '2026-11-11T10:00:01.000Z', status: 'complete', ...extra,
})

describe('AdvisorChatPanel: stored message states (#476 decision 7)', () => {
  it('keeps the receipt review open when the first server message arrives', () => {
    const panel = (messages: AdvisorChatMessageView[]) => (
      <AdvisorChatPanel variant="page" messages={messages} onSendMessage={vi.fn()} householdContext={{ year: 2025, conversation: 'a' }} />
    )
    const view = renderWithQuery(panel([]))
    fireEvent.click(screen.getByTestId('receipt-decisions'))
    expect(screen.getByText('Fragen ausblenden')).toBeTruthy()
    view.rerender(panel([owl('a1', 'Erklärung prüfen')]))
    expect(screen.getByText('Fragen ausblenden')).toBeTruthy()
  })

  it('uses the interview labels in assistant answers and preserves literal user input', () => {
    const raw = 'Spenden (`spenden: "Ja"`) mit Betrag `spenden-betrag: 246 €`. Dazu `interview.fortbildung-kosten` und `meine-notiz`.'
    renderPanel({ messages: [user('u1', raw), owl('a1', raw)] })
    const answer = screen.getByTestId('advisor-assistant-message').textContent
    expect(answer).toContain('Spendenbetrag: 246 €')
    expect(answer).toContain('Fortbildungskosten')
    expect(answer).toContain('meine-notiz')
    expect(screen.getByTestId('advisor-user-message').textContent).toContain('spenden-betrag')
  })

  it('shows a stored aborted answer with its partial text, marked, and replaces the turn on retry', () => {
    const onSendMessage = vi.fn()
    renderPanel({ messages: [user('u1', 'Homeoffice?'), owl('a1', 'Du kannst bis zu', { status: 'aborted' })], onSendMessage })
    const bubble = screen.getByTestId('advisor-message-aborted')
    expect(bubble.textContent).toContain('Du kannst bis zu')
    expect(bubble.textContent).toContain('abgebrochen')
    expect(screen.queryByTestId('advisor-assistant-message')).toBeNull()

    fireEvent.click(screen.getByTestId('advisor-retry'))
    expect(onSendMessage).toHaveBeenCalledWith('Homeoffice?', { replaceFromMessageId: 'u1' })
  })

  it('does not show the stopped answer twice once the stored one has arrived', () => {
    renderPanel({
      messages: [user('u1', 'Homeoffice?'), owl('a1', 'Du kannst bis zu', { status: 'aborted' })],
      stream: {
        abortedTurn: { question: 'Homeoffice?', partialText: 'Du kannst bis zu' },
      },
    })
    expect(screen.getAllByTestId('advisor-message-aborted')).toHaveLength(1)
  })

  it('marks a failed answer as not finished and offers to ask again', () => {
    const onSendMessage = vi.fn()
    renderPanel({ messages: [user('u1', 'Frage'), owl('a1', 'halb', { status: 'failed' })], onSendMessage })
    const bubble = screen.getByTestId('advisor-message-failed')
    expect(bubble.textContent).toContain('nicht fertig geworden')
    expect(bubble.textContent).toContain('halb')
    fireEvent.click(screen.getByTestId('advisor-retry'))
    expect(onSendMessage).toHaveBeenCalledWith('Frage', { replaceFromMessageId: 'u1' })
  })

  it('offers neither rating nor regenerate on an answer that was cut off', () => {
    renderPanel({ messages: [user('u1', 'Frage'), owl('a1', 'halb', { status: 'aborted' })], drafts: { onRateMessage: vi.fn() } })
    expect(screen.queryByTestId('advisor-feedback')).toBeNull()
    expect(screen.queryByTestId('advisor-message-regenerate')).toBeNull()
  })

  it('offers retry only on the latest turn, not on an old interrupted one', () => {
    renderPanel({
      messages: [user('u1', 'Alt'), owl('a1', 'halb', { status: 'aborted' }), user('u2', 'Neu'), owl('a2', 'Fertig.')],
    })
    expect(screen.getByTestId('advisor-message-aborted')).toBeTruthy()
    expect(screen.queryByTestId('advisor-retry')).toBeNull()
  })

  it('leaves a stored answer that is still being written to the live bubble', () => {
    renderPanel({
      messages: [user('u1', 'Frage'), owl('a1', '', { status: 'streaming', runId: 'run-1' })],
      stream: {
        isSending: true,
        streamedText: 'Ich schreibe gerade',
      },
    })
    expect(screen.queryByTestId('advisor-assistant-message')).toBeNull()
    expect(screen.getByTestId('advisor-streaming-message').textContent).toContain('Ich schreibe gerade')
  })
})

describe('AdvisorChatPanel: the running turn (#476)', () => {
  it('shows the question at once, before the stored conversation has it', () => {
    renderPanel({ stream: { isSending: true, pendingUserMessage: user('u9', 'Lohnt sich mein Arbeitsweg?') } })
    expect(screen.getAllByTestId('advisor-user-message').map((n) => n.textContent)).toEqual(['Lohnt sich mein Arbeitsweg?'])
  })

  it('does not repeat the question once the stored conversation has it', () => {
    renderPanel({ messages: [user('u9', 'Lohnt sich mein Arbeitsweg?')], stream: { isSending: true, pendingUserMessage: user('u9', 'Lohnt sich mein Arbeitsweg?') } })
    expect(screen.getAllByTestId('advisor-user-message')).toHaveLength(1)
  })

  it('shows the line of thought live above the growing answer, apart from it', () => {
    renderPanel({
      stream: {
        isSending: true,
        streamSteps: [
          { kind: 'status', label: 'Prüfe Akte …' },
          { kind: 'tool', tool: 'simulate_tax_delta', label: 'Simuliere …' },
        ],
        streamedReasoning: 'Erst die Pauschale prüfen.',
        streamedText: 'Ja, das lohnt sich.',
      },
    })
    // Collapsed while the owl works, like a finished answer; one tap opens it.
    expect(screen.queryByTestId('advisor-thought-body')).toBeNull()
    fireEvent.click(screen.getByTestId('advisor-thought-toggle'))
    expect(screen.getByTestId('advisor-thought-reasoning').textContent).toBe('Erst die Pauschale prüfen.')
    expect(screen.getByTestId('advisor-streaming-message').textContent).toContain('Ja, das lohnt sich.')
    expect(screen.getByTestId('advisor-streaming-message').textContent).not.toContain('Erst die Pauschale')
  })

  it('shows reasoning that arrives before the first word of the answer', () => {
    renderPanel({ stream: { isSending: true, streamedReasoning: 'Ich schaue in die Akte.' } })
    fireEvent.click(screen.getByTestId('advisor-thought-toggle'))
    expect(screen.getByTestId('advisor-thought-reasoning').textContent).toBe('Ich schaue in die Akte.')
    expect(screen.getByTestId('advisor-thinking')).toBeTruthy()
  })

  it('says when the connection is being restored', () => {
    renderPanel({ stream: { isSending: true, reconnecting: true, streamedText: 'Bis zu ' } })
    expect(screen.getByTestId('advisor-reconnecting').textContent).toContain('Verbindung wird wiederhergestellt')
  })
})

describe('AdvisorChatPanel: line of thought and rating on stored answers (#476)', () => {
  it('keeps the line of thought with the answer, collapsed', () => {
    renderPanel({
      messages: [user('u1', 'Frage'), owl('a1', 'Antwort.', { reasoning: 'Erst die Pauschale prüfen.', meta: { steps: ['Prüfe Akte …', 'Simuliere …'] } })],
    })
    expect(screen.getByTestId('advisor-thought-toggle').textContent).toContain('Nachgedacht · 2 Schritte')
    expect(screen.queryByTestId('advisor-thought-body')).toBeNull()
    fireEvent.click(screen.getByTestId('advisor-thought-toggle'))
    expect(screen.getByTestId('advisor-thought-reasoning').textContent).toBe('Erst die Pauschale prüfen.')
  })

  it('rates a finished answer and shows the stored rating', () => {
    const onRateMessage = vi.fn()
    renderPanel({
      messages: [user('u1', 'Frage'), owl('a1', 'Antwort.', { feedback: { rating: 'down', reason: 'unklar' } })],
      drafts: {
        onRateMessage,
      },
    })
    expect(screen.getByTestId('advisor-feedback-down').getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByTestId('advisor-feedback-up'))
    expect(onRateMessage).toHaveBeenCalledWith('a1', 'up', undefined)
  })

  it('offers no rating where the chat cannot store one', () => {
    renderPanel({ messages: [user('u1', 'Frage'), owl('a1', 'Antwort.')] })
    expect(screen.queryByTestId('advisor-feedback')).toBeNull()
  })
})

describe('AdvisorChatPanel: several drafts in one answer (ADR-0066)', () => {
  const draft = (actionId: string, label: string, newValue: string): AdvisorActionProposal => ({
    actionId, status: 'pending', screen: 'commute', field: `f-${actionId}`, instance: null, label,
    previousValue: null, newValue, beforeRefundEur: 0, afterRefundEur: 0, deltaEur: 0, reason: 'vom Nutzer genannt',
    sourceId: 'estg-9' as AdvisorActionProposal['sourceId'],
  })

  it('shows one card per draft, each applied on its own', () => {
    const onApplyAction = vi.fn()
    renderPanel({
      messages: [user('u1', 'Drei Dinge'), owl('a1', 'Drei Entwürfe.', { meta: { actions: [draft('d1', 'Homeoffice-Tage', '30'), draft('d2', 'Handwerkerkosten', '5000'), draft('d3', 'Spenden', '200')] } })],
      drafts: {
        onApplyAction,
      },
    })
    const cards = screen.getAllByTestId('advisor-action-card')
    expect(cards).toHaveLength(3)
    expect(cards.map((c) => c.textContent).join(' ')).toContain('Handwerkerkosten')
    fireEvent.click(screen.getAllByTestId('advisor-action-apply-btn')[1]!)
    expect(onApplyAction).toHaveBeenCalledWith('d2')
  })

  it('says what could not be prepared, with the reason', () => {
    renderPanel({
      messages: [user('u1', 'Miete 9600'), owl('a1', 'Ich habe es vorbereitet.', { meta: { notStaged: [{ label: 'Mieteinnahmen', reason: 'Es gibt noch kein Vermietungsobjekt.' }] } })],
    })
    const notice = screen.getByTestId('advisor-not-staged')
    expect(notice.textContent).toContain('Nicht vorbereitet')
    expect(notice.textContent).toContain('Mieteinnahmen: Es gibt noch kein Vermietungsobjekt.')
  })

  it('offers the way into the mask when a record has to be created first', () => {
    const onInspectMask = vi.fn()
    renderPanel({
      messages: [user('u1', 'Miete 9600'), owl('a1', 'Lege das Objekt bitte an.', { meta: { notStaged: [{ label: 'Mieteinnahmen', reason: 'Es ist noch kein Vermietungsobjekt angelegt.', screen: 'vermietung' }] } })],
      drafts: {
        onInspectMask,
      },
    })
    fireEvent.click(screen.getByTestId('advisor-not-staged-open-mask'))
    expect(onInspectMask).toHaveBeenCalledWith('vermietung')
  })

  it('shows a computed effect in either direction, and says when nothing changes', () => {
    renderPanel({
      messages: [owl('a1', 'Drei.', { meta: { actions: [
        { ...draft('d1', 'Spenden', '300'), effect: 'computed', deltaEur: 96 },
        { ...draft('d2', 'Homeoffice-Tage', '0'), effect: 'computed', deltaEur: -120 },
        { ...draft('d3', 'Fortbildung', '100'), effect: 'computed', deltaEur: 0 },
      ] } })],
    })
    expect(screen.getByTestId('advisor-action-delta').textContent).toContain('96')
    expect(screen.getByTestId('advisor-action-delta-negative').textContent).toContain('120')
    expect(screen.getByTestId('advisor-action-effect-none').textContent).toContain('Ändert die Schätzung nicht')
  })

  it('shows no figure for an effect that cannot be computed yet, and the reason', () => {
    renderPanel({
      messages: [owl('a1', 'Vorbereitet.', { meta: { action: { ...draft('d1', 'Spenden', '300'), effect: 'not-computable', effectHint: 'Wirkung erst berechenbar, wenn die Lohnsteuerbescheinigung da ist.' } } })],
    })
    expect(screen.getByTestId('advisor-action-effect-open').textContent).toContain('Wirkung noch offen')
    expect(screen.getByTestId('advisor-action-effect-hint').textContent).toContain('Lohnsteuerbescheinigung')
    expect(screen.queryByTestId('advisor-action-delta')).toBeNull()
  })

  it('shows what the check of the answer found, under the answer', () => {
    renderPanel({
      messages: [owl('a1', 'Ich habe es eingetragen.', { meta: { notices: [{ kind: 'claims-write', text: 'Die Eule trägt nichts selbst ein.' }] } })],
    })
    expect(screen.getByTestId('advisor-answer-notices').textContent).toContain('Hinweis der App')
    expect(screen.getByTestId('advisor-answer-notice-claims-write').textContent).toContain('trägt nichts selbst ein')
  })

  it('draws the dividing line after the last summarised message, and keeps every message (#481)', () => {
    renderPanel({
      messages: [user('u1', 'Alte Frage'), owl('a1', 'Alte Antwort'), user('u2', 'Neue Frage'), owl('a2', 'Neue Antwort')],
      context: { percent: 30, level: 'ok', canSummarize: false, summary: 'Kurzfassung.', summarizedUntilMessageId: 'a1' },
    })
    expect(screen.getAllByTestId('advisor-assistant-message')).toHaveLength(2)
    const divider = screen.getByTestId('advisor-summary-divider')
    const [older, newer] = screen.getAllByTestId('advisor-assistant-message')
    expect(older!.compareDocumentPosition(divider) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(divider.compareDocumentPosition(newer!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('shows the context ring in the composer', () => {
    renderPanel({ messages: [], context: { percent: 12, level: 'ok', canSummarize: false } })
    expect(screen.getByTestId('advisor-context-ring')).toBeTruthy()
  })

  it('shows why the model did not answer under a rule-based answer, and under a failed one (#487)', () => {
    const onSendMessage = vi.fn()
    renderPanel({
      messages: [user('u1', 'Frage'), owl('a1', 'Ich habe deine Akte im Blick.', { meta: { modelFailure: { reason: 'quota', detail: 'Gemini · HTTP 429' } } })],
      onSendMessage,
    })
    expect(screen.getByTestId('advisor-model-failure-text').textContent).toContain('Kontingent')
    fireEvent.click(screen.getByTestId('advisor-model-failure-retry'))
    expect(onSendMessage).toHaveBeenCalledWith('Frage', { replaceFromMessageId: 'u1' })
  })

  it('explains a rule-based reply only once when both providers failed', () => {
    renderPanel({
      stream: { basisMode: true },
      messages: [user('u1', 'Welches Steuerjahr ist geöffnet?'), owl('a1', '2025', { meta: { modelFailure: { reason: 'not-configured', detail: 'Claude · HTTP 401' } } })],
    })
    expect(screen.getAllByText(/festen Regeln/)).toHaveLength(1)
    expect(screen.getByTestId('advisor-model-failure-detail').textContent).toContain('Claude · HTTP 401')
  })

  it('keeps the rules notice without a model failure', () => {
    renderPanel({ stream: { basisMode: true }, messages: [owl('a1', '2025')] })
    expect(screen.getByTestId('advisor-basis-mode').textContent).toContain('festen Regeln')
  })

  it('names the reason of a failed answer', () => {
    renderPanel({ messages: [user('u1', 'Frage'), owl('a1', 'halb', { status: 'failed', meta: { modelFailure: { reason: 'network', detail: 'Gemini' } } })] })
    expect(screen.getByTestId('advisor-message-failed').textContent).toContain('Verbindung zum Sprachmodell')
    expect(screen.getByTestId('advisor-retry')).toBeTruthy()
  })

  it('keeps the scanned certificate in its own review card', () => {
    renderPanel({
      messages: [owl('a1', 'Erkannt.', { meta: { lstbScan: {} as NonNullable<AdvisorChatMessageView['meta']>['lstbScan'], actions: [draft('d1', 'Bruttolohn', '62000')] } })],
    })
    expect(screen.getByTestId('advisor-lstb-scan-card')).toBeTruthy()
    expect(screen.queryByTestId('advisor-action-card')).toBeNull()
  })
})
