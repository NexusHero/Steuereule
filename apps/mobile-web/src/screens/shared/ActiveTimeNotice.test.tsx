// ADR-0126 §6 — the notice about the counted time: shown until it is answered, and what each answer sends.
import { describe, expect, it } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { server } from '../../../test/test-msw-server'
import { renderWithQuery } from '../../../test/test-render'
import { ActiveTimeNotice } from './ActiveTimeNotice'

const URL_PATTERN = '*/v1/aktive-zeit'

/** A server whose user has not answered the notice; it records the answer and reports it from then on. */
function unanswered(): { answer: () => unknown } {
  let answer: unknown = null
  server.use(
    http.get(URL_PATTERN, () => HttpResponse.json({ tracking: answer !== null && (answer as { tracking: boolean }).tracking, informed: answer !== null, years: [] })),
    http.put(URL_PATTERN, async ({ request }) => {
      answer = await request.json()
      return HttpResponse.json({ tracking: (answer as { tracking: boolean }).tracking, informed: true, years: [] })
    }),
  )
  return { answer: () => answer }
}

describe('ActiveTimeNotice (ADR-0126)', () => {
  it('says what is counted and stored, and goes once the user lets the time be counted', async () => {
    const sent = unanswered()
    renderWithQuery(<ActiveTimeNotice />)
    const notice = await screen.findByTestId('aktive-zeit-hinweis')
    expect(notice.textContent).toContain('Gespeichert werden nur die Summe je Steuerjahr')
    expect(notice.textContent).toContain('Profil → Datenschutz')
    fireEvent.click(screen.getByTestId('aktive-zeit-hinweis-zaehlen'))
    await waitFor(() => expect(sent.answer()).toEqual({ tracking: true }))
    await waitFor(() => expect(screen.queryByTestId('aktive-zeit-hinweis')).toBeNull())
  })

  it('goes after „Nicht zählen“ too, with that answer', async () => {
    const sent = unanswered()
    renderWithQuery(<ActiveTimeNotice />)
    fireEvent.click(await screen.findByTestId('aktive-zeit-hinweis-nicht'))
    await waitFor(() => expect(sent.answer()).toEqual({ tracking: false }))
    await waitFor(() => expect(screen.queryByTestId('aktive-zeit-hinweis')).toBeNull())
  })

  it('is not shown to a user who has answered, or while the state is not known', async () => {
    renderWithQuery(<ActiveTimeNotice />)
    await waitFor(() => expect(screen.queryByTestId('aktive-zeit-hinweis')).toBeNull())
    server.use(http.get(URL_PATTERN, () => HttpResponse.json({ message: 'x' }, { status: 500 })))
    renderWithQuery(<ActiveTimeNotice />)
    expect(screen.queryByTestId('aktive-zeit-hinweis')).toBeNull()
  })

  it('says so when the answer cannot be saved, and stays', async () => {
    server.use(
      http.get(URL_PATTERN, () => HttpResponse.json({ tracking: false, informed: false, years: [] })),
      http.put(URL_PATTERN, () => HttpResponse.json({ message: 'x' }, { status: 500 })),
    )
    renderWithQuery(<ActiveTimeNotice />)
    fireEvent.click(await screen.findByTestId('aktive-zeit-hinweis-zaehlen'))
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(screen.getByTestId('aktive-zeit-hinweis')).toBeTruthy()
  })
})
