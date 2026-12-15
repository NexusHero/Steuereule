import { describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { server } from '../../../test/test-msw-server'
import { renderWithQuery } from '../../../test/test-render'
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
    renderWithQuery(<ChatHouseholdSetup taxYear={2025} message="Wir sind verheiratet." />)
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
    renderWithQuery(<ChatHouseholdSetup taxYear={2025} message="Meine Frau arbeitet in Basel." />)
    fireEvent.click(await screen.findByTestId('chat-haushalt-spaeter'))
    expect(screen.queryByTestId('chat-haushalt-oeffnen')).toBeNull()
    expect(write).not.toHaveBeenCalled()
  })
})
