// The Strom's own pages (ADR-0089): the basis page, the selection page and a topic page. Each one
// answers through the same interview endpoint as the catalogues, in the order the server admits.
import { describe, it, expect, vi } from 'vitest'
import { screen, fireEvent, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import type { Answers } from '@steuereule/core'
import { server } from '../../../test/test-msw-server'
import { StromOptionsContext } from './stromOptions'
import { AuswahlPage, BasisPage, TopicPage } from './StromPages'
import { effectOf } from './stromEffects'
import { renderWithQuery } from '../../../test/test-render'

const YEAR = 2025
const BASIS: Answers = { job: 'Angestellt', ausland: 'Nein', kinder: 'Nein', familienstand: 'Ledig' }

function wrap(ui: React.ReactElement) {
  return renderWithQuery(ui)
}

/** Records every answer the page sends, in order. */
function recordPosts(): { readonly questionId: string; readonly value: string }[] {
  const posts: { questionId: string; value: string }[] = []
  server.use(
    http.post(`*/v1/steuerjahre/${YEAR}/interview/antworten`, async ({ request }) => {
      posts.push((await request.json()) as { questionId: string; value: string })
      return HttpResponse.json({ nextStep: { kind: 'done' }, openItems: 0 }, { status: 200 })
    }),
  )
  return posts
}


describe('the basis page', () => {
  it('asks only what branches, on one page, and sends it top-down on Weiter', async () => {
    const posts = recordPosts()
    const onSaved = vi.fn()
    wrap(<BasisPage taxYear={YEAR} stored={{}} onSaved={onSaved} />)

    fireEvent.click(screen.getByTestId('interview-option-job-Beides'))
    // Self-employment on the side is a notice in place, not a page of its own.
    expect(screen.getByTestId('strom-hinweis-gewerbe')).toBeTruthy()
    fireEvent.click(screen.getByTestId('interview-option-ausland-Nein'))
    fireEvent.click(screen.getByTestId('interview-option-kinder-1 Kind'))
    fireEvent.click(screen.getByTestId('interview-option-familienstand-Verheiratet'))
    // Married: what the partner does joins the same page (ADR-0088).
    fireEvent.click(screen.getByTestId('interview-option-partner-job-Rente'))
    fireEvent.click(screen.getByTestId('strom-weiter'))

    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(posts.map((p) => `${p.questionId}=${p.value}`)).toEqual([
      'job=Beides',
      'gewerbe=weiter',
      'ausland=Nein',
      'kinder=1 Kind',
      'familienstand=Verheiratet',
      'partner-job=Rente',
    ])
  })

  it('offers the second business only with support enabled and drops stale wage questions on a switch', async () => {
    const posts = recordPosts()
    const onSaved = vi.fn()
    const page = (enabled: boolean) => <StromOptionsContext.Provider value={{ selfEmployment: enabled }}>
      <BasisPage taxYear={YEAR} stored={{ ...BASIS, familienstand: 'Verheiratet' }} onSaved={onSaved} />
    </StromOptionsContext.Provider>
    const { rerender } = wrap(page(false))
    expect(screen.queryByTestId('interview-option-partner-job-Beides')).toBeNull()
    rerender(page(true))
    fireEvent.click(screen.getByTestId('interview-option-partner-job-Beides'))
    fireEvent.click(screen.getByTestId('interview-option-partner-ausland-Ja, in die Schweiz'))
    fireEvent.click(screen.getByTestId('interview-option-partner-job-Selbstständig'))
    expect(screen.queryByTestId('interview-option-partner-ausland-Nein')).toBeNull()
    fireEvent.click(screen.getByTestId('strom-weiter'))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(posts).toEqual([{ questionId: 'partner-job', value: 'Selbstständig' }])
  })

  it('names what is still missing instead of sending half a page', async () => {
    const posts = recordPosts()
    wrap(<BasisPage taxYear={YEAR} stored={{}} onSaved={() => {}} />)
    fireEvent.click(screen.getByTestId('interview-option-job-Angestellt'))
    fireEvent.click(screen.getByTestId('strom-weiter'))
    expect((await screen.findByTestId('strom-fehlt-ausland')).textContent).toBe('Bitte wähle eine Antwort aus.')
    expect(screen.getByText('Noch 3 Fragen offen')).toBeTruthy()
    expect(document.activeElement?.id).toBe('strom-label-ausland')
    fireEvent.click(screen.getByTestId('interview-option-ausland-Ja, in die Schweiz'))
    expect(screen.queryByTestId('strom-fehlt-ausland')).toBeNull()
    expect(screen.getByText('Noch 3 Fragen offen')).toBeTruthy()
    fireEvent.click(screen.getByTestId('interview-option-ausland-Nein'))
    expect(screen.getByText('Noch 2 Fragen offen')).toBeTruthy()
    expect(posts).toEqual([])
  })
})

describe('the selection page', () => {
  it('shows every topic on one page and sends Ja for the chosen, Nein for the rest', async () => {
    const posts = recordPosts()
    const onSaved = vi.fn()
    wrap(<AuswahlPage taxYear={YEAR} stored={BASIS} onSaved={onSaved} />)

    expect(screen.getByText('Was trifft 2025 auf dich zu?')).toBeTruthy()
    fireEvent.click(screen.getByTestId('strom-thema-spenden'))
    fireEvent.click(screen.getByTestId('strom-thema-kv-pv'))
    expect(screen.getByTestId('strom-weiter').textContent).toContain('Weiter mit 2 Themen')
    fireEvent.click(screen.getByTestId('strom-weiter'))

    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(posts).toContainEqual({ questionId: 'spenden', value: 'Ja' })
    expect(posts).toContainEqual({ questionId: 'kv-pv', value: 'Ja' })
    expect(posts).toContainEqual({ questionId: 'umzug', value: 'Nein' })
    expect(posts.some((p) => p.questionId === 'vorauszahlungen-gate' && p.value === 'Nein')).toBe(true)
  })

  it('keeps rare topics behind "Mehr anzeigen"', () => {
    recordPosts()
    wrap(<AuswahlPage taxYear={YEAR} stored={BASIS} onSaved={() => {}} />)
    expect(screen.queryByTestId('strom-thema-abfindung')).toBeNull()
    fireEvent.click(screen.getByTestId('strom-mehr'))
    expect(screen.getByTestId('strom-thema-abfindung')).toBeTruthy()
  })

  it('asks the kind of a side job right there', async () => {
    const posts = recordPosts()
    const onSaved = vi.fn()
    wrap(<AuswahlPage taxYear={YEAR} stored={BASIS} onSaved={onSaved} />)
    fireEvent.click(screen.getByTestId('strom-thema-nebenjob'))
    fireEvent.click(screen.getByTestId('strom-weiter'))
    expect(await screen.findByTestId('strom-fehlt-art-nebenjob')).toBeTruthy()
    fireEvent.click(screen.getByTestId('strom-art-nebenjob-Midijob'))
    fireEvent.click(screen.getByTestId('strom-weiter'))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(posts).toContainEqual({ questionId: 'nebenjob', value: 'Midijob' })
  })

  it('asks before leaving out a topic that already holds an amount, and keeps it on "Doch behalten"', async () => {
    const posts = recordPosts()
    const onSaved = vi.fn()
    wrap(<AuswahlPage taxYear={YEAR} stored={{ ...BASIS, spenden: 'Ja', 'spenden-betrag': '300' }} onSaved={onSaved} />)
    expect(screen.getByTestId('strom-bisher-spenden').textContent).toContain('300')
    fireEvent.click(screen.getByTestId('strom-thema-spenden'))
    fireEvent.click(screen.getByTestId('strom-weiter'))
    expect(await screen.findByTestId('strom-abwaehlen')).toBeTruthy()
    fireEvent.click(screen.getByTestId('strom-abwaehlen-nein'))
    expect(posts).toEqual([])
    fireEvent.click(screen.getByTestId('strom-weiter'))
    fireEvent.click(await screen.findByTestId('strom-abwaehlen-ja'))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(posts).toContainEqual({ questionId: 'spenden', value: 'Nein' })
  })
})

describe('a topic page', () => {
  it('focuses the stored amount and labels the return to the official form', async () => {
    wrap(<TopicPage taxYear={YEAR} topic="fortbildung" slug="fortbildung" stored={{ fortbildung: 'Ja', 'fortbildung-kosten': '595' }} prior={{}} onSaved={vi.fn()} correctingForm />)
    const amount = await screen.findByTestId('katalog-input-fortbildung-kosten')
    expect(document.activeElement === amount).toBe(true)
    expect(screen.getByTestId('strom-weiter').textContent).toBe('Speichern und zum Formular zurück')
    expect(screen.queryByTestId('strom-spaeter')).toBeNull()
  })

  function estimateOf(from: number) {
    return HttpResponse.json({ kind: 'spanne', result: { from, to: from } }, { status: 200 })
  }

  it('shows all amounts of the topic together and remembers what the page changed in the estimate', async () => {
    const posts = recordPosts()
    let refund = 500
    server.use(http.get(`*/v1/steuerjahre/${YEAR}/steuerschaetzung`, () => estimateOf(refund)))
    const onSaved = vi.fn(() => {})
    const { client } = wrap(<TopicPage taxYear={YEAR} stored={{ ...BASIS, 'kv-pv': 'Ja' }} prior={{}} topic="kv-pv" slug="krankenversicherung" onSaved={onSaved} />)

    expect(screen.getByTestId('katalog-input-kv-pv-betrag')).toBeTruthy()
    expect(screen.getByTestId('katalog-input-pv-betrag')).toBeTruthy()
    expect(screen.getByTestId('katalog-input-kv-wahl-betrag')).toBeTruthy()
    expect(screen.getByTestId('strom-wirkungszeile').textContent).toContain('Anlage Vorsorgeaufwand')

    fireEvent.click(screen.getByTestId('katalog-option-kv-pv-art-Privat'))
    fireEvent.change(screen.getByTestId('katalog-input-kv-pv-betrag'), { target: { value: '4200' } })
    fireEvent.change(screen.getByTestId('katalog-input-pv-betrag'), { target: { value: '600' } })
    fireEvent.change(screen.getByTestId('katalog-input-kv-wahl-betrag'), { target: { value: '0' } })
    server.use(
      http.post(`*/v1/steuerjahre/${YEAR}/interview/antworten`, async ({ request }) => {
        posts.push((await request.json()) as { questionId: string; value: string })
        refund = 1340
        return HttpResponse.json({ nextStep: { kind: 'done' }, openItems: 0 }, { status: 200 })
      }),
    )
    fireEvent.click(screen.getByTestId('strom-weiter'))

    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(posts.map((p) => p.questionId)).toEqual(['kv-pv-art', 'kv-pv-betrag', 'pv-betrag', 'kv-wahl-betrag'])
    expect(effectOf(client, YEAR, 'krankenversicherung')).toBe(840)
  })

  it.each(['haushalt-dienstleistung-betrag', 'haushalt-minijob-betrag'])('protects an entered %s from the trades shortcut', (id) => {
    wrap(<TopicPage taxYear={YEAR} stored={{ ...BASIS, 'haushalt-gate': 'Ja', [id]: '300' }} prior={{}} topic="haushalt-gate" slug="haushalt" onSaved={vi.fn()} />)
    expect(screen.queryByTestId('strom-handwerker')).toBeNull()
    expect((screen.getByTestId(`katalog-input-${id}`) as HTMLInputElement).value).toBe('300')
  })

  it('only records zero for the other household costs after explicit confirmation', async () => {
    const posts = recordPosts()
    const onSaved = vi.fn()
    wrap(<TopicPage taxYear={YEAR} stored={{ ...BASIS, 'haushalt-gate': 'Ja', 'haushalt-handwerker-betrag': '350' }} prior={{}} topic="haushalt-gate" slug="haushalt" onSaved={onSaved} />)
    fireEvent.click(screen.getByTestId('strom-handwerker'))
    expect(screen.queryByTestId('katalog-input-haushalt-minijob-betrag')).toBeNull()
    fireEvent.change(screen.getByTestId('katalog-input-haushalt-handwerker-rechnungsbetrag'), { target: { value: '800' } })
    fireEvent.click(screen.getByTestId('strom-weiter'))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(posts).toEqual([
      { questionId: 'haushalt-dienstleistung-betrag', value: '0' },
      { questionId: 'haushalt-handwerker-rechnungsbetrag', value: '800' },
      { questionId: 'haushalt-minijob-betrag', value: '0' },
    ])
  })

  it('keeps a malformed edit visible and never saves the preceding valid prefix', async () => {
    const posts = recordPosts()
    const saved = vi.fn()
    wrap(<TopicPage taxYear={YEAR} stored={{ ...BASIS, spenden: 'Ja' }} prior={{}} topic="spenden" slug="spenden" onSaved={saved} />)
    const field = screen.getByTestId('katalog-input-spenden-betrag') as HTMLInputElement
    fireEvent.change(field, { target: { value: '245' } })
    fireEvent.change(field, { target: { value: '245,391' } })
    fireEvent.blur(field)
    fireEvent.click(screen.getByTestId('strom-weiter'))
    expect(field.value).toBe('245,391')
    expect(screen.getByText(/Das ist kein Betrag/)).toBeTruthy()
    expect(posts).toEqual([])
    expect(saved).not.toHaveBeenCalled()
    fireEvent.change(field, { target: { value: '245,39' } })
    fireEvent.blur(field)
    expect(field.value).toBe('246')
    expect(screen.getByText(/Für das Formular auf 246/)).toBeTruthy()
    fireEvent.click(screen.getByTestId('strom-weiter'))
    await waitFor(() => expect(posts).toEqual([{ questionId: 'spenden-betrag', value: '246' }]))
  })

  it('defers a missing course amount and keeps a recorded donation intact', async () => {
    const posts = recordPosts()
    const onSaved = vi.fn()
    wrap(<TopicPage taxYear={YEAR} stored={{ ...BASIS, fortbildung: 'Ja', spenden: 'Ja', 'spenden-betrag': '180' }} prior={{}} topic="fortbildung" slug="fortbildung" onSaved={onSaved} />)
    fireEvent.click(screen.getByTestId('strom-spaeter'))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(posts).toEqual([{ questionId: 'fortbildung-kosten', value: 'spaeter' }])
  })

  it('"Später" marks the amounts that may wait and moves on', async () => {
    const posts = recordPosts()
    const onSaved = vi.fn()
    wrap(<TopicPage taxYear={YEAR} stored={{ ...BASIS, spenden: 'Ja' }} prior={{}} topic="spenden" slug="spenden" onSaved={onSaved} />)
    fireEvent.click(screen.getByTestId('strom-spaeter'))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(posts).toEqual([{ questionId: 'spenden-betrag', value: 'spaeter' }])
  })

  it('offers last year’s donation with one tap', () => {
    recordPosts()
    wrap(<TopicPage taxYear={YEAR} stored={{ ...BASIS, spenden: 'Ja' }} prior={{ 'spenden-betrag': '250' }} topic="spenden" slug="spenden" onSaved={() => {}} />)
    fireEvent.click(screen.getByTestId('wie-vorjahr-spenden-betrag'))
    expect((screen.getByTestId('katalog-input-spenden-betrag') as HTMLInputElement).value).toBe('250')
  })
})
