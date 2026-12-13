// The Strom's Riester page offers last year's wage as the Riester income, as the catalogue does (ADR-0101 §22).
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { server } from '../../../test/test-msw-server'
import { renderWithQuery } from '../../../test/test-render'
import { StromFields } from './StromFields'

const copy = { question: (id: string) => id, option: (_: string, value: string) => value, notice: () => [] }

describe('StromFields — Riester income from last year’s certificate', () => {
  it('fills the answer from last year’s wage when pressed', async () => {
    server.use(
      http.get('*/v1/steuerjahre/2025/lstb', () =>
        HttpResponse.json({ bruttoarbeitslohn: { kind: 'erfasst', value: 52000 }, lohnsteuer: { kind: 'offen' }, sozialversicherung: { kind: 'offen' }, state: { kind: 'unvollstaendig', open: [], unclear: [] } }),
      ),
    )
    const onChange = vi.fn()
    renderWithQuery(<StromFields steps={['riester-einnahmen-vorjahr']} draft={{}} onChange={onChange} copy={copy} idPrefix="katalog" taxYear={2026} />)
    fireEvent.click(await screen.findByTestId('riester-einnahmen-aus-lstb'))
    expect(onChange).toHaveBeenCalledWith('riester-einnahmen-vorjahr', '52000')
  })
})
