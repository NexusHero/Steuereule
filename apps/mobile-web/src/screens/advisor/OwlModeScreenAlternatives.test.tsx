import { openOwlActions } from '../../../test/owl-actions'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { ThemeProvider } from '@steuereule/ui'
import type { AdvisorActionProposal, AdvisorChatMessageView } from '@steuereule/core'
import { createAppI18n } from '../../i18n/app-i18n'
import { OwlModeScreen } from './OwlModeScreen'

const draft = (actionId: string, field: string, newValue: string, extra: Partial<AdvisorActionProposal> = {}): AdvisorActionProposal => ({
  actionId,
  status: 'pending',
  screen: 'interview',
  field,
  instance: null,
  label: `Entwurf ${actionId}`,
  previousValue: null,
  newValue,
  beforeRefundEur: 0,
  afterRefundEur: 0,
  deltaEur: 0,
  reason: '',
  sourceId: 'estg-10b',
  ...extra,
})

const assistant = (id: string, meta: AdvisorChatMessageView['meta']): AdvisorChatMessageView => ({
  id,
  role: 'assistant',
  content: 'Antwort.',
  meta,
  createdAt: '2026-11-14T10:00:00.000Z',
  status: 'complete',
})

// A comparison stored without groups: its two paths still exclude each other.
const TWO_PATHS = assistant('a1', {
  twoPaths: {
    title: 'Zwei Wege',
    sourceId: 'estg-4-5-6c',
    safePath: draft('p-safe', 'homeoffice', '1–2 Tage pro Woche'),
    maxPath: { ...draft('p-max', 'homeoffice', 'Fast immer'), evidenceHint: 'Nachweis' },
  },
})

function renderScreen(messages: readonly AdvisorChatMessageView[], onApplyAction = vi.fn()) {
  const i18n = createAppI18n('de')
  render(
    <I18nextProvider i18n={i18n}>
      <ThemeProvider mode="light">
        <OwlModeScreen taxYear={2026} initialCards={[]} initialMessages={messages} drafts={{ onApplyAction }} />
      </ThemeProvider>
    </I18nextProvider>,
  )
  openOwlActions()
  fireEvent.click(screen.getByTestId('eule-hints-pill'))
  return onApplyAction
}

function setViewportWidth(width: number) {
  Object.defineProperty(document.documentElement, 'clientWidth', { value: width, configurable: true })
  window.dispatchEvent(new Event('resize'))
}

beforeEach(() => setViewportWidth(1024))
afterEach(() => setViewportWidth(0))

describe('the workbench never applies alternatives together (K1)', () => {
  it('keeps uncertain receipts available for individual review', async () => {
    const onApply = renderScreen([assistant('scan', { actions: [
      draft('receipt-1', 'spenden-betrag', '500', { confidenceStatus: 'pruefen' }),
      draft('receipt-2', 'homeoffice', '60'),
    ] })])
    const batch = screen.getByTestId('eule-batch-apply-btn')
    expect(batch.getAttribute('aria-disabled') === 'true' || batch.hasAttribute('disabled')).toBe(true)
    fireEvent.click(screen.getByTestId('draft-review-receipt-1'))
    await waitFor(() => expect(onApply).toHaveBeenCalledWith('receipt-1'))
  })

  it('counts hidden conflicting companion answers equally in the chat and the workbench', () => {
    renderScreen([assistant('a1', { actions: [
      draft('d1', 'spenden-betrag', '100', { companionFields: { spenden: 'Ja' } }),
      draft('d2', 'spenden', 'Nein'), draft('other', 'fortbildung-kosten', '300'),
    ] })])
    const count = screen.getByTestId('chat-review-count').textContent
    expect(count).toContain('2 von 3')
    expect(screen.getByTestId('eule-review-count').textContent).toBe(count)
    const batch = screen.getByTestId('eule-batch-apply-btn')
    expect(batch.getAttribute('aria-disabled') === 'true' || batch.hasAttribute('disabled')).toBe(true)
  })

  it('disables the batch button and says to pick one of the paths', () => {
    renderScreen([TWO_PATHS])
    const batch = screen.getByTestId('eule-batch-apply-btn')
    expect(batch.getAttribute('aria-disabled') === 'true' || batch.hasAttribute('disabled')).toBe(true)
    expect(screen.getByTestId('eule-batch-alternatives-hint').textContent).toBe('Wähle einen der Wege. Beide zusammen geht nicht.')
  })

  it('applies only the path the user picks', async () => {
    const onApply = renderScreen([TWO_PATHS])
    fireEvent.click(screen.getByTestId('eule-batch-apply-btn'))
    expect(onApply).not.toHaveBeenCalled()
    fireEvent.click(screen.getByTestId('draft-choose-p-safe'))
    await waitFor(() => expect(onApply).toHaveBeenCalledWith('p-safe'))
    expect(onApply).toHaveBeenCalledTimes(1)
  })

  it('treats two drafts on the same field from different answers as alternatives too', () => {
    renderScreen([
      assistant('a1', { action: draft('d1', 'spenden-betrag', '100') }),
      assistant('a2', { action: draft('d2', 'spenden-betrag', '300') }),
    ])
    expect(screen.getByTestId('eule-batch-alternatives-hint')).toBeDefined()
  })

  it('allows individual review but blocks a batch containing an uncertain amount', () => {
    const apply = renderScreen([assistant('a1', {
      actions: [draft('d1', 'spenden-betrag', '100'), draft('d2', 'fortbildung-kosten', '300', { confidenceStatus: 'pruefen' })],
    })])
    const batch = screen.getByTestId('eule-batch-apply-btn')
    expect(batch.getAttribute('aria-disabled') === 'true' || batch.hasAttribute('disabled')).toBe(true)
    expect(screen.queryByTestId('draft-choose-d1')).toBeNull()
    fireEvent.click(screen.getByTestId('draft-review-d2'))
    expect(apply).toHaveBeenCalledWith('d2')
  })

  it('only applies selected drafts and never falls back to all on an empty selection', async () => {
    const apply = renderScreen([assistant('a1', {
      actions: [draft('course', 'fortbildung-kosten', '300'), draft('other', 'spenden-betrag', '100')],
    })])
    const course = screen.getByTestId('draft-select-course')
    expect(course.getAttribute('role')).toBe('checkbox')
    expect(course.getAttribute('aria-checked')).toBe('true')
    // The test SVG stub renders a View. The tick is decorative inside the labelled checkbox.
    const mark = course.querySelector('[aria-hidden="true"]')
    expect(mark?.childElementCount).toBe(1)
    fireEvent.click(course)
    expect(course.getAttribute('aria-checked')).toBe('false')
    expect(mark?.childElementCount).toBe(0)
    fireEvent.click(screen.getByTestId('draft-select-other'))
    fireEvent.click(screen.getByTestId('eule-batch-apply-btn'))
    expect(apply).not.toHaveBeenCalled()
    fireEvent.click(screen.getByTestId('draft-select-other'))
    fireEvent.click(screen.getByTestId('eule-batch-apply-btn'))
    expect(screen.getByTestId('draft-select-other').getAttribute('aria-checked')).toBe('true')
    await waitFor(() => expect(apply).toHaveBeenCalledWith('other'))
    expect(apply).toHaveBeenCalledTimes(1)
  })

  it('keeps the batch button for drafts that go together, and shows an open effect as open', () => {
    renderScreen([
      assistant('a1', {
        actions: [draft('d1', 'spenden-betrag', '100'), draft('d2', 'homeOfficeDays', '80', { screen: 'commute', sourceId: 'estg-4-5-6c', effect: 'not-computable' })],
      }),
    ])
    expect(screen.queryByTestId('eule-batch-alternatives-hint')).toBeNull()
    expect(screen.queryByTestId('draft-choose-d1')).toBeNull()
    expect(screen.getByTestId('draft-effect-open-d2').textContent).toBe('Wirkung noch offen')
    const batch = screen.getByTestId('eule-batch-apply-btn')
    expect(batch.getAttribute('aria-disabled') === 'true' || batch.hasAttribute('disabled')).toBe(false)
  })
})
