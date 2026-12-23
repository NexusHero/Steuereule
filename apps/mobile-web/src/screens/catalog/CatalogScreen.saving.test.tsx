// Katalog, how answers are sent: one after another in the order given, closing the sheet waits for an answer
// still on its way, and a lost answer keeps the sheet open once.
import type { ReactNode } from 'react'
import { describe, it, expect, vi } from 'vitest'
import { act, screen, fireEvent, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { server } from '../../../test/test-msw-server'
import { renderWithQuery } from '../../../test/test-render'
import { LeaveGuardProvider, useLeaveGuardHost, type LeaveGuardHost } from '../../forms/leaveGuard'
import { CatalogScreen } from './CatalogScreen'

const TAX_YEAR = 2026
let sheet: LeaveGuardHost | null = null

function Sheet({ children }: { readonly children: ReactNode }) {
  const host = useLeaveGuardHost()
  sheet = host
  return <LeaveGuardProvider host={host}>{children}</LeaveGuardProvider>
}

/** The catalogue opens on „dhf“; every POST waits until the test releases it. */
function heldAnswers(status: () => number = () => 200) {
  const bodies: unknown[] = []
  const release: (() => void)[] = []
  let open = 0
  let maxOpen = 0
  server.use(
    http.get(`*/v1/steuerjahre/${TAX_YEAR}/interview`, () =>
      HttpResponse.json({ answers: {}, nextStep: { kind: 'question', id: 'dhf' }, openItems: 5 }, { status: 200 }),
    ),
    http.post(`*/v1/steuerjahre/${TAX_YEAR}/interview/antworten`, async ({ request }) => {
      bodies.push(await request.json())
      open += 1
      maxOpen = Math.max(maxOpen, open)
      await new Promise<void>((resolve) => release.push(resolve))
      open -= 1
      return HttpResponse.json({ nextStep: { kind: 'question', id: 'umzug' }, openItems: 3 }, { status: status() })
    }),
  )
  return {
    bodies,
    maxOpen: () => maxOpen,
    releaseNext: async () => {
      await waitFor(() => expect(release.length).toBeGreaterThan(0))
      await act(async () => release.shift()!())
    },
  }
}

function renderInSheet() {
  return renderWithQuery(
    <Sheet>
      <CatalogScreen entry="lebenslagen" taxYear={TAX_YEAR} onDone={() => {}} />
    </Sheet>,
  )
}

describe('sending catalogue answers', () => {
  it('sends the answers one after another, in the order they were given', async () => {
    const answers = heldAnswers()
    renderInSheet()
    fireEvent.click(await screen.findByText('Ja'))
    const rent = await screen.findByLabelText('Monatliche Miete am Arbeitsort (Ganzzahlige Euro)')
    fireEvent.change(rent, { target: { value: '650' } })
    fireEvent.click(screen.getByText('Weiter'))

    await waitFor(() => expect(answers.bodies).toHaveLength(1))
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(answers.bodies).toHaveLength(1)
    await answers.releaseNext()
    await answers.releaseNext()

    expect(answers.bodies).toEqual([
      { questionId: 'dhf', value: 'Ja' },
      { questionId: 'dhf-miete', value: '650' },
    ])
    expect(answers.maxOpen()).toBe(1)
  })

  it('closing the sheet waits for an answer still on its way', async () => {
    const answers = heldAnswers()
    renderInSheet()
    fireEvent.click(await screen.findByText('Ja'))
    const leave = vi.fn()
    act(() => sheet!.guardedLeave(leave))
    await waitFor(() => expect(answers.bodies).toHaveLength(1))
    expect(leave).not.toHaveBeenCalled()
    await answers.releaseNext()
    await waitFor(() => expect(leave).toHaveBeenCalledOnce())
  })

  it('a lost answer keeps the sheet open once, says so, and the second try closes it', async () => {
    const answers = heldAnswers(() => 500)
    renderInSheet()
    fireEvent.click(await screen.findByText('Ja'))
    const leave = vi.fn()
    act(() => sheet!.guardedLeave(leave))
    await answers.releaseNext()
    expect(await screen.findByTestId('katalog-speichern-fehler')).toBeTruthy()
    // The question is back.
    expect(screen.getByText('Hast du eine doppelte Haushaltsführung?')).toBeTruthy()
    expect(leave).not.toHaveBeenCalled()

    act(() => sheet!.guardedLeave(leave))
    expect(leave).toHaveBeenCalledOnce()
  })
})
