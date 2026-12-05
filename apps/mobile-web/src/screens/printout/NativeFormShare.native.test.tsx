import { describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { renderInApp } from '../../../test/test-render'
import { NativeFormShare } from './NativeFormShare.native'

const printout = vi.hoisted(() => ({ result: { ok: true, status: 200 } as { ok: boolean; status: number; missing?: string[] } }))
vi.mock('./printoutDownload', () => ({ loadPrintout: vi.fn(async () => printout.result) }))

const render = () => renderInApp(<NativeFormShare year={2025} />)

describe('the PDF hand-over beside the form viewer in the app', () => {
  it('points to the fields above and opens the filled forms as a PDF', async () => {
    render()
    expect(screen.getByText(/Feldern zum Antippen/)).toBeTruthy()
    fireEvent.click(screen.getByTestId('formular-pdf-oeffnen'))
    await waitFor(() => expect(screen.getByTestId('formular-pdf-oeffnen').textContent).toContain('Vordrucke als PDF öffnen'))
    expect(screen.queryByTestId('formular-pdf-fehler')).toBeNull()
  })

  it('names the missing details when the return is incomplete', async () => {
    printout.result = { ok: false, status: 422, missing: ['interview'] }
    render()
    fireEvent.click(screen.getByTestId('formular-pdf-oeffnen'))
    expect(await screen.findByTestId('formular-pdf-fehler')).toBeTruthy()
    expect(screen.getByTestId('formular-pdf-fehler').textContent).toContain('fehlen noch Angaben')
  })

  it('says the PDF could not be made when the request breaks', async () => {
    printout.result = { ok: false, status: 0 }
    render()
    fireEvent.click(screen.getByTestId('formular-pdf-oeffnen'))
    expect((await screen.findByTestId('formular-pdf-fehler')).textContent).toContain('konnte nicht erstellt werden')
  })
})
