// ADR-0118 §7: the unsubscribe link of a reminder e-mail opens a page with one button; only the button's POST turns
// the reminder off, so a scanner that opens the link changes nothing.
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { server } from '../../../test/test-msw-server'
import { renderWithQuery } from '../../../test/test-render'
import { UnsubscribeScreen } from './UnsubscribeScreen'

const BASE_URL = 'http://localhost:3000'

function recordPosts(answer: () => Response) {
  const posts: string[] = []
  server.use(
    http.post(`${BASE_URL}/v1/erinnerungen/abmelden`, ({ request }) => {
      posts.push(new URL(request.url).searchParams.get('token') ?? '')
      return answer()
    }),
  )
  return posts
}

describe('UnsubscribeScreen (ADR-0118 §7)', () => {
  it('turns nothing off by opening the page; the button does, and says which reminder is off', async () => {
    const posts = recordPosts(() => HttpResponse.json({ kind: 'objection-deadline' }))
    const onOpenProfile = vi.fn()
    renderWithQuery(<UnsubscribeScreen token="abc.def" onOpenProfile={onOpenProfile} />)
    expect(screen.getByText('Möchtest du diese Erinnerung nicht mehr per E-Mail bekommen?')).toBeTruthy()
    expect(posts).toEqual([])

    fireEvent.click(screen.getByTestId('erinnerung-abmelden-bestaetigen'))
    expect((await screen.findByTestId('erinnerung-abmelden-fertig')).textContent).toBe('Du bekommst keine Erinnerungen an die Einspruchsfrist mehr.')
    expect(posts).toEqual(['abc.def'])

    fireEvent.click(screen.getByTestId('erinnerung-abmelden-profil'))
    expect(onOpenProfile).toHaveBeenCalled()
  })

  it('names the notice of new reports when that is what was turned off, and says the retrieval goes on', async () => {
    recordPosts(() => HttpResponse.json({ kind: 'new-tax-office-reports' }))
    renderWithQuery(<UnsubscribeScreen token="abc.def" onOpenProfile={() => {}} />)
    fireEvent.click(screen.getByTestId('erinnerung-abmelden-bestaetigen'))
    expect((await screen.findByTestId('erinnerung-abmelden-fertig')).textContent).toBe('Du bekommst keine E-Mails zu neuen Meldungen vom Finanzamt mehr. Der Abruf selbst läuft weiter.')
  })

  it('says a link is not valid when the API did not sign it, and when there is none', async () => {
    recordPosts(() => HttpResponse.json({ message: 'invalid' }, { status: 400 }))
    const { unmount } = renderWithQuery(<UnsubscribeScreen token="forged" onOpenProfile={() => {}} />)
    fireEvent.click(screen.getByTestId('erinnerung-abmelden-bestaetigen'))
    expect(await screen.findByTestId('erinnerung-abmelden-ungueltig')).toBeTruthy()
    unmount()

    renderWithQuery(<UnsubscribeScreen token={undefined} onOpenProfile={() => {}} />)
    expect(screen.getByTestId('erinnerung-abmelden-ungueltig')).toBeTruthy()
    expect(screen.queryByTestId('erinnerung-abmelden-bestaetigen')).toBeNull()
  })

  it('says so when the request failed, and offers the button again', async () => {
    recordPosts(() => HttpResponse.json({ message: 'down' }, { status: 503 }))
    renderWithQuery(<UnsubscribeScreen token="abc.def" onOpenProfile={() => {}} />)
    fireEvent.click(screen.getByTestId('erinnerung-abmelden-bestaetigen'))
    expect((await screen.findByTestId('erinnerung-abmelden-fehler')).textContent).toBe('Das hat nicht geklappt. Versuche es später noch einmal.')
    await waitFor(() => expect(screen.getByTestId('erinnerung-abmelden-bestaetigen').getAttribute('aria-disabled')).not.toBe('true'))
  })
})
