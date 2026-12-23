// „Ich habe die Erklärung abgegeben“ (ADR-0098, product owner decision) against the generated
// `useSubmissionController*` hooks and `POST/DELETE /v1/steuerjahre/:jahr/abgabe`, MSW-mocked to the
// contract: today is proposed, the day is sent as ISO, a wrong day or an existing Bescheid says so,
// and the filing can be withdrawn while no Bescheid exists.
import { describe, expect, it } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { isoDateToGerman } from '@steuereule/ui'
import { renderWithQuery } from '../../../test/test-render'
import { server } from '../../../test/test-msw-server'
import { todayIso } from '../../household/today'
import { SubmissionMarker, type SubmissionMarkerProps } from './SubmissionMarker'
import { confirmAction } from '../../../test/test-confirm'

const URL = '*/v1/steuerjahre/2025/abgabe'

function renderMarker(props: SubmissionMarkerProps) {
  return renderWithQuery(<SubmissionMarker {...props} />)
}

describe('SubmissionMarker', () => {
  it('is one line until it is opened', () => {
    renderMarker({ year: 2025, submission: null })
    expect(screen.getByText('Erklärung abgegeben?')).toBeTruthy()
    expect(screen.queryByTestId('cockpit-abgabe-datum')).toBeNull()
    expect(screen.getByTestId('cockpit-abgabe-marke-toggle').getAttribute('aria-expanded')).toBe('false')
  })

  it('proposes today and marks the year as filed on that day', async () => {
    let body: unknown = null
    server.use(
      http.post(URL, async ({ request }) => {
        body = await request.json()
        return HttpResponse.json({ status: 'eingereicht', submittedOn: todayIso(), replacedPrevious: false })
      }),
    )
    renderMarker({ year: 2025, submission: null })
    fireEvent.click(screen.getByTestId('cockpit-abgabe-marke-toggle'))
    expect((screen.getByTestId('cockpit-abgabe-datum') as HTMLInputElement).value).toBe(isoDateToGerman(todayIso()))
    fireEvent.click(screen.getByTestId('cockpit-abgabe-abgegeben'))
    expect((await screen.findByTestId('cockpit-abgabe-marke-status')).textContent).toBe('Gespeichert: Das Jahr ist eingereicht und wartet auf den Bescheid.')
    expect(body).toEqual({ submittedOn: todayIso() })
  })

  it('sends the day the user typed, and says when it lies outside what the server accepts', async () => {
    let body: unknown = null
    server.use(
      http.post(URL, async ({ request }) => {
        body = await request.json()
        return HttpResponse.json({ message: 'submittedOn' }, { status: 400 })
      }),
    )
    renderMarker({ year: 2025, submission: null })
    fireEvent.click(screen.getByTestId('cockpit-abgabe-marke-toggle'))
    fireEvent.change(screen.getByTestId('cockpit-abgabe-datum'), { target: { value: '03.03.2025' } })
    fireEvent.click(screen.getByTestId('cockpit-abgabe-abgegeben'))
    expect((await screen.findByTestId('cockpit-abgabe-marke-status')).textContent).toBe('Das Datum muss nach dem Ende von 2025 liegen und darf nicht in der Zukunft sein.')
    expect(body).toEqual({ submittedOn: '2025-03-03' })
  })

  it('does not send an incomplete date', async () => {
    renderMarker({ year: 2025, submission: null })
    fireEvent.click(screen.getByTestId('cockpit-abgabe-marke-toggle'))
    fireEvent.change(screen.getByTestId('cockpit-abgabe-datum'), { target: { value: '03.0' } })
    fireEvent.click(screen.getByTestId('cockpit-abgabe-abgegeben'))
    expect((await screen.findByTestId('cockpit-abgabe-marke-status')).textContent).toBe('Bitte ein vollständiges Datum eintragen (TT.MM.JJJJ).')
  })

  it('shows a filed year as waiting for its Bescheid and withdraws it', async () => {
    let deleted = false
    server.use(
      http.delete(URL, ({ request }) => {
        deleted = new globalThis.URL(request.url).searchParams.get('versionId') === 'test-1'
        return new HttpResponse(null, { status: 204 })
      }),
    )
    const view = renderMarker({ year: 2025, submission: { status: 'eingereicht', submittedOn: '2026-03-10', withdrawable: true, versionId: 'test-1' } })
    expect(screen.getByTestId('cockpit-abgabe-marke-stand').textContent).toBe('Eingereicht am 10.03.2026 · wartet auf Bescheid')
    fireEvent.click(screen.getByTestId('cockpit-abgabe-zuruecknehmen'))
    confirmAction('submissionWithdraw')
    expect((await screen.findByTestId('cockpit-abgabe-marke-status')).textContent).toBe('Letzten Abgabevermerk zurückgenommen.')
    expect(deleted).toBe(true)
    // once the cockpit knows the year as open again, the date and the button stand there, not folded away
    view.rerender(<SubmissionMarker year={2025} submission={null} />)
    expect(screen.getByTestId('cockpit-abgabe-abgegeben')).toBeTruthy()
    expect(screen.getByTestId('cockpit-abgabe-marke-toggle').getAttribute('aria-expanded')).toBe('true')
  })

  it('offers an explicit correction without withdrawing or sending the filed version', async () => {
    let count = 0
    server.use(http.post(URL, () => {
      count++
      return HttpResponse.json({ status: 'eingereicht', submittedOn: todayIso(), replacedPrevious: true })
    }))
    renderMarker({ year: 2025, submission: { status: 'eingereicht', submittedOn: '2026-03-10', withdrawable: true, versionId: 'test-1' } })
    fireEvent.click(screen.getByTestId('cockpit-correction'))
    expect(count).toBe(0)
    fireEvent.click(screen.getByTestId('cockpit-abgabe-abgegeben'))
    expect(await screen.findByText(/vorherige Fassung bleibt/)).toBeTruthy()
    expect(count).toBe(1)
  })

  it('keeps the filing once a Bescheid exists, and offers no withdrawal then', async () => {
    server.use(http.delete(URL, () => HttpResponse.json({ code: 'SUBMISSION_HAS_ASSESSMENT' }, { status: 409 })))
    const { unmount } = renderMarker({ year: 2025, submission: { status: 'eingereicht', submittedOn: '2026-03-10', withdrawable: true, versionId: 'test-1' } })
    fireEvent.click(screen.getByTestId('cockpit-abgabe-zuruecknehmen'))
    confirmAction('submissionWithdraw')
    expect((await screen.findByTestId('cockpit-abgabe-marke-status')).textContent).toBe('Es ist schon ein Bescheid erfasst; die Abgabe bleibt bestehen.')
    unmount()
    renderMarker({ year: 2025, submission: { status: 'bescheid', submittedOn: '2026-03-10', withdrawable: false } })
    expect(screen.getByTestId('cockpit-abgabe-marke-stand').textContent).toBe('Eingereicht am 10.03.2026 · Bescheid erfasst')
    expect(screen.queryByTestId('cockpit-abgabe-zuruecknehmen')).toBeNull()
    expect(screen.queryByTestId('cockpit-correction')).toBeNull()
    expect(screen.getByText(/Änderungsentwurf.*Bescheid/)).toBeTruthy()
  })
})
