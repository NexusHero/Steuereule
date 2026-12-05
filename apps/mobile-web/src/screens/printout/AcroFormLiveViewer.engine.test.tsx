// The Vordruck in the app (ADR-0122 rule 9): the page is drawn by the app's PDF engine (pdf.js in a web view) and shown
// as an image; the fields on it are the same tappable boxes as on the web. The engine is a fake that answers like the page.
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import type { LiveFormDto } from '@steuereule/api-client'
import { renderWithQuery } from '../../../test/test-render'
import { AcroFormLiveViewer } from './AcroFormLiveViewer'
import { createEngineLoader } from './acroFormEngineLoader'
import type { PdfEngine } from '../../lib/native/pdfEngine/pdfEngine'

function fakeEngine(): { engine: PdfEngine; render: ReturnType<typeof vi.fn>; open: ReturnType<typeof vi.fn> } {
  const render = vi.fn(async (_doc: string, page: number, scale: number) => `data:image/png;base64,PAGE${page}@${scale}`)
  const open = vi.fn(async () => ({ docId: 'd1', numPages: 2 }))
  const engine: PdfEngine = {
    open,
    page: async () => ({ width: 595, height: 842, annotations: [{ fieldName: 'anlN.kz110', rect: [10, 700, 110, 720], textAlignment: 2 }] }),
    render,
    text: async () => ({ pages: [], attachments: [] }),
    close: async () => undefined,
  }
  return { engine, render, open }
}

const LIVE = [{ formular: 'anlage-n', instances: [{ person: 'A', entityId: null, values: { 'anlN.kz110': '58000' } }] }] as unknown as readonly LiveFormDto[]

function renderViewer(onInspectField = vi.fn()) {
  const { engine, render, open } = fakeEngine()
  const fetchBytes = vi.fn(async () => new Uint8Array([37, 80, 68, 70]))
  renderWithQuery(<AcroFormLiveViewer year={2025} initialForm="anlage-n" liveForms={LIVE} loader={createEngineLoader(engine, fetchBytes)} onInspectField={onInspectField} />)
  return { render, open, fetchBytes, onInspectField }
}

describe('the form viewer drawn by the PDF engine', () => {
  it('opens the template of the year and form once and shows the page the engine drew', async () => {
    const { open, fetchBytes } = renderViewer()
    const image = await screen.findByTestId('acro-seite-bild')
    expect(image.getAttribute('src') ?? image.querySelector('img')?.getAttribute('src') ?? image.style.backgroundImage).toContain('PAGE1')
    expect(fetchBytes).toHaveBeenCalledWith(2025, 'anlage-n')
    expect(open).toHaveBeenCalledTimes(1)
  })

  it('shows the printed values on the fields over the page and lets a field be tapped to its mask', async () => {
    const { onInspectField } = renderViewer()
    const field = await screen.findByLabelText(/Anlage N · Zeile 6.*: 58000/)
    fireEvent.click(field)
    await waitFor(() => expect(onInspectField).toHaveBeenCalledWith(expect.any(String), expect.any(String), 'A'))
  })

  it('draws the next page when the person pages on, and again at a new zoom', async () => {
    const { render } = renderViewer()
    await screen.findByTestId('acro-seite-bild')
    const first = render.mock.calls.length
    fireEvent.click(screen.getByText('Seite ▶'))
    await waitFor(() => expect(render.mock.calls.some((call) => call[1] === 2)).toBe(true))
    fireEvent.click(screen.getByText(/Zoom/))
    await waitFor(() => expect(render.mock.calls.length).toBeGreaterThan(first + 1))
  })

  it('says the page could not be drawn, with a retry, when the engine fails', async () => {
    const engine: PdfEngine = {
      ...fakeEngine().engine,
      render: async () => {
        throw new Error('engine down')
      },
    }
    renderWithQuery(<AcroFormLiveViewer year={2025} initialForm="anlage-n" liveForms={LIVE} loader={createEngineLoader(engine, async () => new Uint8Array([1]))} />)
    expect(await screen.findByTestId('acro-vorlage-fehler')).toBeTruthy()
    expect(screen.getByTestId('acro-vorlage-erneut')).toBeTruthy()
  })
})
