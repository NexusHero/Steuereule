// The cockpit says one notice under the next step and folds the others, and keeps the income to one line under the refund.
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import type { PrepaymentStateDto, YearPreviewDto } from '@steuereule/api-client'
import { noPrepaymentNotice, noYearPreview, server } from '../../../test/test-msw-server'
import { renderWithQuery } from '../../../test/test-render'
import { CockpitNoticeStack } from './CockpitNoticeStack'
import { CockpitScreen } from './CockpitScreen'

const YEAR = 2026
const PREVIEW = { ...noYearPreview(YEAR), estimate: { kind: 'spanne', result: { from: 620, to: 910 } }, standIns: ['wageTaxCertificate'] } as YearPreviewDto
const TO_ADJUST = {
  ...noPrepaymentNotice(YEAR),
  proposal: { ...noPrepaymentNotice(YEAR).proposal, kind: 'reduce', differenceEur: -4900 },
} as PrepaymentStateDto

function serve(prepayment: PrepaymentStateDto, preview: YearPreviewDto) {
  server.use(
    http.get('*/v1/steuerjahre/:jahr/vorauszahlungen', () => HttpResponse.json(prepayment)),
    http.get('*/v1/steuerjahre/:jahr/vorschau', () => HttpResponse.json(preview)),
  )
}

function renderStack(annexes: { annex: 'anlageN'; unconfirmed: number; values: [] }[] = []) {
  return renderWithQuery(
    <CockpitNoticeStack
      year={YEAR}
      isSignedIn
      wageTaxAllowance={null}
      onOpenPrepayments={vi.fn()}
      onOpenYearPreview={vi.fn()}
      confirmation={{ annexes, taskCount: 0, status: { kind: 'bestimmt', value: 50000 } }}
    />,
  )
}

describe('CockpitNoticeStack', () => {
  it('shows what needs the user’s confirmation first and folds the two hints', async () => {
    serve(TO_ADJUST, PREVIEW)
    renderStack([{ annex: 'anlageN', unconfirmed: 2, values: [] }])

    const toggle = await screen.findByText('Weitere Hinweise (2)')
    expect(screen.getByTestId('bestaetigung-hinweis')).toBeTruthy()
    expect(screen.queryByTestId('vorauszahlungen-hinweis')).toBeNull()
    expect(screen.queryByTestId('vorschau-hinweis')).toBeNull()

    fireEvent.click(toggle)
    expect(screen.getByTestId('cockpit-weitere-hinweise').getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByTestId('vorauszahlungen-hinweis')).toBeTruthy()
    expect(screen.getByTestId('vorschau-hinweis')).toBeTruthy()
  })

  it('shows a retained zero on an earlier return without offering a current-year adjustment', async () => {
    serve({ ...TO_ADJUST, year: 2025, paidInInterviewEur: 0, noticeTotalEur: 1200 }, PREVIEW)
    const open = vi.fn()
    renderWithQuery(<CockpitNoticeStack year={2025} isSignedIn wageTaxAllowance={null} onOpenPrepayments={open} checkPaidAmount />)
    const hint = await screen.findByTestId('vorauszahlungen-hinweis')
    expect(hint.textContent).toMatch(/2025.*0\s€.*1\.200\s€/)
    expect(hint.textContent).not.toContain('Herabsetzung')
    fireEvent.click(screen.getByTestId('vorauszahlungen-hinweis-oeffnen'))
    expect(open).toHaveBeenCalledOnce()
  })

  it('shows a single hint openly, with nothing to unfold', async () => {
    serve(noPrepaymentNotice(YEAR), PREVIEW)
    renderStack()
    expect(await screen.findByTestId('vorschau-hinweis')).toBeTruthy()
    expect(screen.queryByTestId('cockpit-weitere-hinweise')).toBeNull()
  })
})

describe('the income under a refund', () => {
  it('is one line whose Herkunft opens on tap', async () => {
    server.use(
      http.get(`*/v1/steuerjahre/${YEAR}/cockpit`, () => HttpResponse.json({ taxYear: YEAR, openItems: 0, submission: null, status: { kind: 'bestimmt', value: 48000 } })),
      http.get(`*/v1/steuerjahre/${YEAR}/steuerschaetzung`, () => HttpResponse.json({ kind: 'spanne', result: { from: 300, to: 400 }, churchTaxOpen: false })),
    )
    renderWithQuery(<CockpitScreen taxYear={YEAR} onOpenInterview={() => {}} />)

    expect((await screen.findByTestId('cockpit-einkommen')).textContent).toMatch(/48\.000/)
    expect(screen.getAllByText('Erfasstes Einkommen')).toHaveLength(1)
    expect(screen.queryByText('Herkunft')).toBeNull()
    fireEvent.click(screen.getByTestId('cockpit-einkommen-details'))
    expect(screen.getByText('Herkunft')).toBeTruthy()
  })
})
