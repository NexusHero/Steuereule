// The Strom's Riester page offers last year's wage as the Riester income, as the catalogue does (ADR-0101 §22).
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { server } from '../../../test/test-msw-server'
import { renderWithQuery } from '../../../test/test-render'
import { StromFields } from './StromFields'

/** LStB Zeilen 22–27 of the year before with only the employee's pension contribution (Zeile 23) recorded. */
const lines = (rvArbeitnehmer: number | null) => ({
  rvArbeitnehmer, rvArbeitgeber: null, kvArbeitnehmer: null, pvArbeitnehmer: null, avArbeitnehmer: null, zuschussPv: null,
  solidaritaetszuschlag: null, zuschuesseKvPv: null, zuschussKv: null, sozialversicherung: null, subsidyOpen: false,
})

const copy = { question: (id: string) => id, option: (_: string, value: string) => value, notice: () => [] }

describe('StromFields — Riester income from last year’s certificate', () => {
  it('fills the income worked back from last year’s pension contribution when pressed', async () => {
    server.use(
      http.get('*/v1/steuerjahre/2025/lstb', () =>
        HttpResponse.json({ bruttoarbeitslohn: { kind: 'erfasst', value: 52000 }, lohnsteuer: { kind: 'offen' }, sozialversicherung: { kind: 'offen' }, state: { kind: 'unvollstaendig', open: [], unclear: [] } }),
      ),
      http.get('*/v1/steuerjahre/2025/lstb-zeilen', () => HttpResponse.json(lines(4836))),
    )
    const onChange = vi.fn()
    renderWithQuery(<StromFields steps={['riester-einnahmen-vorjahr']} draft={{}} onChange={onChange} copy={copy} idPrefix="katalog" taxYear={2026} />)
    fireEvent.click(await screen.findByTestId('riester-einnahmen-aus-lstb'))
    expect(onChange).toHaveBeenCalledWith('riester-einnahmen-vorjahr', '52000')
  })
})
