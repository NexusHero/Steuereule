import { describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { server } from '../../../test/test-msw-server'
import { renderWithQuery } from '../../../test/test-render'
import { AdvisorChatPanel } from './AdvisorChatPanel'
import { ChatHouseholdSetup } from './ChatHouseholdSetup'

const url = '*/v1/steuerjahre/2025/kopplung'

describe('local household choice inside the conversation', () => {
  it('only writes on a deliberate filing choice and returns to the conversation', async () => {
    const saved: unknown[] = []
    server.use(
      http.get(url, () => HttpResponse.json({ filingType: saved.length ? 'zusammen' : 'keine' })),
      http.put(url, async ({ request }) => {
        saved.push(await request.json())
        return HttpResponse.json({ filingType: 'zusammen' })
      }),
    )
    renderWithQuery(<ChatHouseholdSetup taxYear={2025} />)
    fireEvent.click(await screen.findByTestId('chat-haushalt-oeffnen'))
    expect(saved).toEqual([])
    fireEvent.click(await screen.findByTestId('kopplung-zusammen'))
    await waitFor(() => expect(saved).toEqual([{ filingType: 'zusammen' }]))
    fireEvent.click(screen.getByTestId('chat-haushalt-zurueck'))
    expect(screen.queryByTestId('kopplung-zusammen')).toBeNull()
  })

  it('can skip without creating a partner or making a filing choice', async () => {
    const write = vi.fn()
    server.use(http.get(url, () => HttpResponse.json({ filingType: 'keine' })), http.put(url, () => { write(); return HttpResponse.error() }))
    renderWithQuery(<ChatHouseholdSetup taxYear={2025} />)
    fireEvent.click(await screen.findByTestId('chat-haushalt-spaeter'))
    expect(screen.queryByTestId('chat-haushalt-oeffnen')).toBeNull()
    expect(write).not.toHaveBeenCalled()
  })
})

describe('household before the first typed draft', () => {
  const text = 'Meine Frau und ich haben 51000 Euro Brutto. Bitte übernimm das.'
  it('keeps the household decision next to the draft with no competing starts or previous answer label', async () => {
    server.use(http.get(url, () => HttpResponse.json({ filingType: 'keine' })))
    renderWithQuery(<AdvisorChatPanel variant="page" messages={[]} stream={{ basisMode: true }} quickChips={['Spenden']} householdContext={{ year: 2025, conversation: null }} onSendMessage={vi.fn()} />)
    const input = screen.getByTestId('advisor-chat-input')
    expect(screen.queryByTestId('advisor-basis-mode')).toBeNull()
    expect(screen.getByTestId('advisor-quick-chips')).toBeTruthy()
    fireEvent.change(input, { target: { value: text } })
    const skip = await screen.findByTestId('chat-haushalt-spaeter')
    expect(screen.queryByTestId('advisor-empty-state')).toBeNull()
    expect(screen.queryByTestId('advisor-composer-switches')).toBeNull()
    expect(input.compareDocumentPosition(skip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.queryByTestId('advisor-quick-chips')).toBeNull()
    expect(screen.getByTestId('advisor-privacy-notice')).toBeTruthy()
    fireEvent.click(skip)
    expect(screen.queryByTestId('advisor-quick-chips')).toBeNull()
    fireEvent.change(input, { target: { value: '' } })
    expect(screen.getByTestId('advisor-quick-chips')).toBeTruthy()
  })

  it.each(['open', 'skip', 'offline'])('keeps the original in the composer, including on Enter, until an explicit resend (%s)', async mode => {
    const send = vi.fn()
    const save = vi.fn()
    server.use(
      http.get(url, () => mode === 'offline' ? HttpResponse.error() : HttpResponse.json({ filingType: 'keine' })),
      http.put(url, () => { save(); return HttpResponse.error() }),
    )
    renderWithQuery(<AdvisorChatPanel variant="page" messages={[]} householdContext={{ year: 2025, conversation: null }} onSendMessage={send} />)
    const input = screen.getByTestId('advisor-chat-input') as HTMLTextAreaElement
    fireEvent.change(input, { target: { value: text } })
    const skip = await screen.findByTestId('chat-haushalt-spaeter')
    fireEvent.keyDown(input, { key: 'Enter' })
    fireEvent.click(screen.getByTestId('advisor-chat-send'))
    expect(send).not.toHaveBeenCalled()
    if (mode === 'open') {
      fireEvent.click(screen.getByTestId('chat-haushalt-oeffnen'))
      fireEvent.click(await screen.findByTestId('chat-haushalt-zurueck'))
    } else fireEvent.click(skip)
    expect(await screen.findByTestId('chat-haushalt-bereit')).toBeTruthy()
    expect(input.value).toBe(text)
    expect(save).not.toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()
    fireEvent.click(screen.getByTestId('advisor-chat-send'))
    expect(send.mock.calls.map(args => args[0])).toEqual([text])
  })

  it('does not interrupt a household with an existing decision', async () => {
    const send = vi.fn()
    server.use(http.get(url, () => HttpResponse.json({ filingType: 'zusammen', personB: { firstName: 'Alex' } })))
    renderWithQuery(<AdvisorChatPanel variant="page" messages={[]} householdContext={{ year: 2025, conversation: null }} onSendMessage={send} />)
    fireEvent.change(screen.getByTestId('advisor-chat-input'), { target: { value: text } })
    await waitFor(() => expect(screen.getByTestId('advisor-chat-send').getAttribute('aria-disabled')).not.toBe('true'))
    fireEvent.click(screen.getByTestId('advisor-chat-send'))
    expect(send).toHaveBeenCalledOnce()
  })
})
