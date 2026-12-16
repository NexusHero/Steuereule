// The live Vordruck: the page it shows with the values the printout prints, how it is paged and
// zoomed, what a click does (jump to the mask, or edit in place in expert mode) and what it says
// when a save is refused. The PDF itself is a fake loader — only the geometry matters here.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { ApiError, type LiveFormDto } from '@steuereule/api-client'
import { receiptInboxHandler } from '../../../test/test-receipt-inbox'
import { server } from '../../../test/test-msw-server'
import { renderWithQuery } from '../../../test/test-render'
import { AcroFormLiveViewer, type AcroAnnotationBox, type AcroFormPdfLoader } from './AcroFormLiveViewer'
import type { SaveAcroField } from './useAcroFieldSaver'

const ANNOTATIONS: readonly AcroAnnotationBox[] = [
  { fieldName: 'anlN.kz110', rect: [10, 700, 110, 720], textAlignment: 2 },
  { fieldName: 'est1a.wohnort', rect: [120, 700, 220, 720], textAlignment: 1 },
  { fieldName: 'anlN.kz320', rect: [10, 650, 110, 670] },
  { fieldName: 'est1a.religion', rect: [10, 600, 110, 620] },
  { fieldName: 'anlN.kz140', rect: [300, 600, 400, 620] },
  { fieldName: 'est1a.einzelveranlagung', rect: [300, 650, 312, 662] },
]

function loaderOf(pages = 2, annotations: readonly AcroAnnotationBox[] = ANNOTATIONS): AcroFormPdfLoader & { loadTemplate: ReturnType<typeof vi.fn> } {
  const page = {
    getViewport: ({ scale }: { scale: number }) => ({ width: 595 * scale, height: 842 * scale, convertToViewportRectangle: (r: readonly [number, number, number, number]) => r }),
    render: () => ({ promise: Promise.resolve() }),
    getAnnotations: async () => annotations,
  }
  return { loadTemplate: vi.fn(async () => ({ numPages: pages, getPage: async () => page })) }
}

const LIVE: readonly LiveFormDto[] = [
  { formular: 'est-1-a', instances: [{ person: 'A', entityId: null, values: { 'est1a.wohnort': 'Lörrach', 'est1a.einzelveranlagung': true } }] },
  { formular: 'anlage-n', instances: [{ person: 'A', entityId: null, values: { 'anlN.kz110': '58000', 'anlN.kz320': '420' } }] },
  {
    formular: 'anlage-kind',
    instances: [
      { person: 'A', entityId: 'k1', values: { 'anlKind.vorname': 'Lina' } },
      { person: 'A', entityId: 'k2', values: { 'anlKind.vorname': 'Noah' } },
    ],
  },
] as unknown as readonly LiveFormDto[]

function renderViewer(props: Partial<Parameters<typeof AcroFormLiveViewer>[0]> = {}) {
  const loader = (props.loader as ReturnType<typeof loaderOf> | undefined) ?? loaderOf()
  renderWithQuery(<AcroFormLiveViewer year={2025} initialForm="anlage-n" liveForms={LIVE} loader={loader} {...props} />)
  return loader
}

afterEach(() => server.resetHandlers())

describe('AcroFormLiveViewer — reading', () => {
  it('shows the printed values on their fields and counts the filled ones', async () => {
    renderViewer()
    expect(await screen.findByText(/6 AcroForm-Felder auf dieser Seite \(2 befüllt\)/)).toBeTruthy()
    expect(screen.getByLabelText(/Anlage N · Zeile 5.*: 58000/)).toBeTruthy()
  })

  it('shows a ticked checkbox as a cross', async () => {
    renderViewer({ initialForm: 'est-1-a' })
    expect(await screen.findByLabelText(/einzelveranlagung: ✕/)).toBeTruthy()
  })

  it('restores a year-specific position without saving input values', async () => {
    const positions = new Map([[2025, { id: 'anlage-n', page: 2, scale: 1.5 }]])
    const loader = renderViewer({ initialForm: undefined, positions })
    expect(await screen.findByText('2 / 2')).toBeTruthy()
    expect(loader.loadTemplate).toHaveBeenCalledWith(2025, 'anlage-n')
    fireEvent.click(screen.getByText('◀ Seite'))
    await waitFor(() => expect(positions.get(2025)).toEqual({ id: 'anlage-n', page: 1, scale: 1.5 }))
  })

  it('publishes only a valid form, page and zoom to restore a route after reload', async () => {
    const remember = vi.fn()
    renderViewer({ position: { page: 2, scale: 1.5, remember } })
    await screen.findByText('2 / 2')
    expect(screen.getByText('Zoom 150 %')).toBeTruthy()
    fireEvent.click(screen.getByText('◀ Seite'))
    await waitFor(() => expect(remember).toHaveBeenLastCalledWith('anlage-n', 1, 1.5))
    expect(JSON.stringify(remember.mock.calls)).not.toContain('58000')
  })

  it('pages through the form and stops at both ends', async () => {
    const loader = renderViewer()
    await screen.findByText('1 / 2')
    fireEvent.click(screen.getByText('◀ Seite'))
    expect(screen.getByText('1 / 2')).toBeTruthy()
    fireEvent.click(screen.getByText('Seite ▶'))
    expect(await screen.findByText('2 / 2')).toBeTruthy()
    fireEvent.click(screen.getByText('Seite ▶'))
    expect(screen.getByText('2 / 2')).toBeTruthy()
    fireEvent.click(screen.getByText('◀ Seite'))
    expect(await screen.findByText('1 / 2')).toBeTruthy()
    expect(loader.loadTemplate).toHaveBeenCalledWith(2025, 'anlage-n')
  })

  it('cycles the zoom and wraps around after the largest', async () => {
    renderViewer()
    const zoom = await screen.findByText(/Zoom \d+ %/)
    const read = () => Number(/(\d+) %/.exec(screen.getByText(/Zoom \d+ %/).textContent ?? '')?.[1])
    fireEvent.click(zoom)
    const first = read()
    for (let i = 0; i < 8 && read() !== 100; i += 1) fireEvent.click(screen.getByText(/Zoom \d+ %/))
    expect(first).toBeGreaterThanOrEqual(100)
    expect(read()).toBe(100)
  })

  it('downloads the template once per year and Vordruck, however often the page or the zoom changes', async () => {
    const loader = renderViewer()
    await screen.findByText('1 / 2')
    fireEvent.click(screen.getByText('Seite ▶'))
    await screen.findByText('2 / 2')
    for (let i = 0; i < 3; i += 1) fireEvent.click(screen.getByText(/Zoom \d+ %/))
    fireEvent.click(screen.getByText('◀ Seite'))
    await screen.findByText('1 / 2')
    await waitFor(() => expect(screen.queryByText('Lade hochauflösenden AcroForm-Vordruck …')).toBeNull())
    expect(loader.loadTemplate).toHaveBeenCalledTimes(1)

    // Another Vordruck is a download of its own; coming back to one already seen is not.
    fireEvent.click(screen.getByText('Anlage Kind'))
    await waitFor(() => expect(loader.loadTemplate).toHaveBeenCalledWith(2025, 'anlage-kind'))
    fireEvent.click(screen.getByText('Anlage N'))
    await screen.findByText(/6 AcroForm-Felder auf dieser Seite \(2 befüllt\)/)
    expect(loader.loadTemplate).toHaveBeenCalledTimes(2)
  })

  it('switches to another Vordruck and starts on its first page', async () => {
    const loader = renderViewer()
    await screen.findByText('1 / 2')
    fireEvent.click(screen.getByText('Seite ▶'))
    await screen.findByText('2 / 2')
    fireEvent.click(screen.getByText('Anlage Kind'))
    await waitFor(() => expect(loader.loadTemplate).toHaveBeenCalledWith(2025, 'anlage-kind'))
    expect(await screen.findByText('1 / 2')).toBeTruthy()
  })

  it('offers the copies of a Vordruck that is printed more than once and switches between them', async () => {
    renderViewer({
      initialForm: 'anlage-kind',
      liveForms: [
        { formular: 'anlage-kind', instances: [{ person: 'A', entityId: 'k1', values: { 'anlKind.vorname': 'Lina' } }, { person: 'B', entityId: null, values: { 'anlKind.vorname': 'Noah' } }] },
      ] as unknown as readonly LiveFormDto[],
      loader: loaderOf(1, [{ fieldName: 'anlKind.vorname', rect: [10, 700, 110, 720] }]),
    })
    const copies = await screen.findByTestId('acro-copies')
    expect(copies.querySelectorAll('[role="button"], button').length).toBe(2)
    expect(await screen.findByLabelText(/: Lina/)).toBeTruthy()
    fireEvent.click(copies.querySelectorAll('[role="button"], button')[1]!)
    expect(await screen.findByLabelText(/: Noah/)).toBeTruthy()
  })

  it('says why the Vordruck could not be loaded in the shared wording, never „HTTP 503“, and loads again on retry (NC-12)', async () => {
    const loadTemplate = vi.fn(async () => Promise.reject(new ApiError(503, null)))
    renderViewer({ loader: { loadTemplate } })
    expect(await screen.findByText('Der Vordruck konnte nicht geladen werden. Bei uns ist gerade etwas schiefgelaufen. Versuch es gleich noch mal.')).toBeTruthy()
    expect(screen.queryByText(/HTTP/)).toBeNull()
    const calls = loadTemplate.mock.calls.length
    fireEvent.click(screen.getByTestId('acro-vorlage-erneut'))
    await waitFor(() => expect(loadTemplate.mock.calls.length).toBeGreaterThan(calls))
  })

  it('opens a page that failed again on retry without downloading the template again', async () => {
    const loader = loaderOf()
    const doc = await loader.loadTemplate(2025, 'anlage-n')
    const getPage = vi.fn(doc.getPage).mockRejectedValueOnce(new Error('page'))
    loader.loadTemplate.mockClear()
    loader.loadTemplate.mockResolvedValue({ ...doc, getPage })
    renderViewer({ loader })
    fireEvent.click(await screen.findByTestId('acro-vorlage-erneut'))
    expect(await screen.findByText(/6 AcroForm-Felder auf dieser Seite/)).toBeTruthy()
    expect(screen.queryByTestId('acro-vorlage-fehler')).toBeNull()
    expect(getPage).toHaveBeenCalledTimes(2)
    expect(loader.loadTemplate).toHaveBeenCalledTimes(1)
  })

  it('falls back to a generic message for an error without text', async () => {
    renderViewer({ loader: { loadTemplate: vi.fn(async () => Promise.reject('boom')) } })
    expect(await screen.findByText('Der Vordruck konnte nicht geladen werden.')).toBeTruthy()
  })

  it('asks the API for the template when no loader is given and reports a refusal', async () => {
    server.use(http.get('*/v1/steuerjahre/2025/ausdruck/vorlage/anlage-n', () => new HttpResponse(null, { status: 404 })))
    renderWithQuery(<AcroFormLiveViewer year={2025} initialForm="anlage-n" liveForms={LIVE} />)
    expect(await screen.findByText('Der Vordruck konnte nicht geladen werden. Diesen Vordruck gibt es für dieses Jahr nicht.')).toBeTruthy()
  })
})

describe('AcroFormLiveViewer — clicking a field', () => {
  it('names the commute fields without internal IDs or repeated numbers', async () => {
    const loader = loaderOf(2, ['kz110Tage', 'kz111', 'kz112'].map(field => ({ fieldName: 'anlN.' + field, rect: [10, 700, 110, 720] })))
    renderViewer({ loader })
    for (const [index, title] of ['Fahrtage', 'Einfache Entfernung in km', 'Davon mit Pkw in km'].entries()) {
      const label = 'Anlage N · Zeile ' + (29 + index) + ' · ' + title + ' (Kz ' + (110 + index) + ')'
      fireEvent.click(await screen.findByRole('button', { name: new RegExp(title + '.*Person A') }))
      expect(await screen.findByText('Feld ' + label)).toBeTruthy()
    }
  })

  it('jumps to the mask that owns the field', async () => {
    const onInspectField = vi.fn()
    renderViewer({ onInspectField })
    fireEvent.click(await screen.findByLabelText(/Anlage N · Zeile 5.*: 58000/))
    expect(onInspectField).toHaveBeenCalledWith('lstb', 'bruttoarbeitslohn', 'A')
  })

  it('shows the focused field with its value and offers the jump to its mask', async () => {
    const onInspectField = vi.fn()
    renderViewer({ onInspectField, highlightedFieldId: 'anlN.kz110' })
    expect(await screen.findByText(/Feld .*Kz 110/)).toBeTruthy()
    expect(screen.getByText('Eingetragener Wert: 58000')).toBeTruthy()
    fireEvent.click(screen.getByText('Ins Eingabefeld springen →'))
    expect(onInspectField).toHaveBeenCalledWith('lstb', 'bruttoarbeitslohn', 'A')
  })

  it('says that a focused field is empty in the official form', async () => {
    renderViewer({ highlightedFieldId: 'anlN.kz140' })
    expect(await screen.findByText('Derzeit leer im amtlichen Formular')).toBeTruthy()
  })

  it('shows a ticked checkbox in the inspector as ticked', async () => {
    renderViewer({ initialForm: 'est-1-a', highlightedFieldId: 'est1a.einzelveranlagung' })
    expect(await screen.findByText('Eingetragener Wert: ✕ (Angekreuzt)')).toBeTruthy()
  })

  it('follows a new highlighted field', async () => {
    const loader = loaderOf()
    const view = renderWithQuery(<AcroFormLiveViewer year={2025} initialForm="anlage-n" liveForms={LIVE} loader={loader} highlightedFieldId="anlN.kz110" />)
    await screen.findByText(/Feld .*Kz 110/)
    view.rerender(<AcroFormLiveViewer year={2025} initialForm="anlage-n" liveForms={LIVE} loader={loader} highlightedFieldId="anlN.kz140" />)
    expect(await screen.findByText(/Feld .*Kz 140/)).toBeTruthy()
  })
})

describe('AcroFormLiveViewer — expert mode: editing in place', () => {
  function expert(save: SaveAcroField, props: Partial<Parameters<typeof AcroFormLiveViewer>[0]> = {}) {
    return renderViewer({ onSaveAcroField: save, ...props })
  }

  it('marks what can be changed here, what is computed and what stays in its mask', async () => {
    expert(vi.fn())
    expect(await screen.findByTestId('acro-field-editable-anlN.kz110')).toBeTruthy()
    expect(screen.getByTestId('acro-field-computed-anlN.kz320')).toBeTruthy()
    expect(screen.getByTestId('acro-legend')).toBeTruthy()
  })

  it('only selects a field on click and does not leave for the mask', async () => {
    const onInspectField = vi.fn()
    expert(vi.fn(), { onInspectField })
    fireEvent.click(await screen.findByTestId('acro-field-editable-anlN.kz110'))
    expect(await screen.findByText(/Feld .*Kz 110/)).toBeTruthy()
    expect(onInspectField).not.toHaveBeenCalled()
  })

  it('saves an amount typed in the inspector with Enter, as entered, for the copy of the field', async () => {
    const save = vi.fn<SaveAcroField>().mockResolvedValue({ kind: 'saved' })
    expert(save)
    fireEvent.click(await screen.findByTestId('acro-field-editable-anlN.kz110'))
    const input = await screen.findByLabelText('Direkteingabe Anlage N · Zeile 5 (Kz 110 Bruttoarbeitslohn)')
    fireEvent.change(input, { target: { value: '60.000' } })
    fireEvent.keyPress(input, { key: 'Enter', charCode: 13 })
    fireEvent.click(screen.getByText('Direkt speichern'))
    await waitFor(() => expect(save).toHaveBeenCalledWith('anlN.kz110', '60.000', { person: 'A', entityId: null, copies: 1 }))
    expect(await screen.findByTestId('acro-save-feedback')).toBeTruthy()
    expect(screen.getByTestId('acro-save-feedback').textContent).toBe('Gespeichert.')
  })

  it('keeps an invalid entry for correcting and names the reason', async () => {
    const save = vi.fn<SaveAcroField>().mockResolvedValue({ kind: 'invalid', reason: 'amount' })
    expert(save)
    fireEvent.click(await screen.findByTestId('acro-field-editable-anlN.kz110'))
    const input = await screen.findByLabelText('Direkteingabe Anlage N · Zeile 5 (Kz 110 Bruttoarbeitslohn)')
    fireEvent.change(input, { target: { value: '1,5' } })
    fireEvent.click(screen.getByText('Direkt speichern'))
    expect((await screen.findByTestId('acro-save-feedback')).textContent).toBe('Bitte einen ganzen Betrag eingeben, z. B. 68500 oder 68.500.')
    expect((screen.getByLabelText('Direkteingabe Anlage N · Zeile 5 (Kz 110 Bruttoarbeitslohn)') as HTMLInputElement).value).toBe('1,5')
  })

  it.each(['save', 'discard'])('does not silently lose a draft on form change (%s)', async (choice) => {
    const save = vi.fn<SaveAcroField>().mockResolvedValue({ kind: 'saved' })
    expert(save)
    fireEvent.click(await screen.findByTestId('acro-field-editable-anlN.kz110'))
    fireEvent.change(await screen.findByLabelText(/Direkteingabe Anlage N · Zeile 5/), { target: { value: '61000' } })
    fireEvent.click(screen.getByText('Anlage Kind'))
    expect(await screen.findByTestId('acro-pending')).toBeTruthy()
    fireEvent.click(screen.getByText('Beim Feld bleiben'))
    expect((screen.getByLabelText(/Direkteingabe Anlage N · Zeile 5/) as HTMLInputElement).value).toBe('61000')
    fireEvent.click(screen.getByText('Anlage Kind'))
    fireEvent.click(screen.getByText(choice === 'save' ? 'Direkt speichern' : 'Änderungen verwerfen'))
    await waitFor(() => expect(screen.queryByTestId('acro-pending')).toBeNull())
    expect(await screen.findByTestId('acro-copies')).toBeTruthy()
    expect(screen.queryByLabelText(/Direkteingabe Anlage N · Zeile 5/)).toBeNull()
    expect(save).toHaveBeenCalledTimes(choice === 'save' ? 1 : 0)
  })

  it('shows the source of the corrected amount and requires a second save for restoration', async () => {
    const save = vi.fn<SaveAcroField>().mockResolvedValue({ kind: 'saved' })
    renderViewer({ onSaveAcroField: save, fieldOrigin: () => 'Beleg A' })
    fireEvent.click(await screen.findByTestId('acro-field-editable-anlN.kz110'))
    fireEvent.change(await screen.findByLabelText(/Direkteingabe Anlage N · Zeile 5/), { target: { value: '61000' } })
    fireEvent.click(screen.getByText('Direkt speichern'))
    expect((await screen.findByTestId('acro-change')).textContent).toContain('Beleg A')
    fireEvent.click(screen.getByTestId('acro-restore'))
    expect(save).toHaveBeenCalledTimes(1)
    expect((screen.getByLabelText(/Direkteingabe Anlage N · Zeile 5/) as HTMLInputElement).value).toBe('58000')
    expect(screen.getByTestId('acro-restore-review')).toBeTruthy()
  })

  it('says so when the save fails and returns to the stored value', async () => {
    const save = vi.fn<SaveAcroField>().mockRejectedValue(new Error('offline'))
    expert(save)
    fireEvent.click(await screen.findByTestId('acro-field-editable-anlN.kz110'))
    const input = await screen.findByLabelText('Direkteingabe Anlage N · Zeile 5 (Kz 110 Bruttoarbeitslohn)')
    fireEvent.change(input, { target: { value: '61000' } })
    fireEvent.click(screen.getByText('Direkt speichern'))
    expect((await screen.findByTestId('acro-save-feedback')).textContent).toBe('Konnte nicht gespeichert werden. Der vorherige Wert bleibt bestehen.')
    expect((screen.getByLabelText('Direkteingabe Anlage N · Zeile 5 (Kz 110 Bruttoarbeitslohn)') as HTMLInputElement).value).toBe('58000')
  })

  it('does not save an entry that equals the stored value', async () => {
    const save = vi.fn<SaveAcroField>().mockResolvedValue({ kind: 'saved' })
    expert(save)
    fireEvent.click(await screen.findByTestId('acro-field-editable-anlN.kz110'))
    const input = await screen.findByLabelText('Direkteingabe Anlage N · Zeile 5 (Kz 110 Bruttoarbeitslohn)')
    fireEvent.change(input, { target: { value: ' 58000 ' } })
    fireEvent.click(screen.getByText('Direkt speichern'))
    await new Promise((r) => setTimeout(r, 30))
    expect(save).not.toHaveBeenCalled()
  })

  it.each([1, 2])('compares %i applied receipts after reload and restores only an unambiguous draft', async (count) => {
    const save = vi.fn<SaveAcroField>().mockResolvedValue({ kind: 'saved' })
    const applied = { screen: 'lstb', field: 'bruttoarbeitslohn', person: 'A', instance: null, taxYear: 2025, label: 'Lohn', value: '52000.15', actionId: 'original' } as const
    server.use(receiptInboxHandler([
      ...Array.from({ length: count }, (_, i) => ({ id: 'a' + i, fileName: 'Lohn' + i + '.pdf', filledFields: [{ ...applied, actionId: 'a' + i }] })),
      { id: 'b', fileName: 'Andere.pdf', filledFields: [{ ...applied, person: 'B' }, { ...applied, taxYear: 2024 }] },
    ]))
    expert(save)
    fireEvent.click(await screen.findByTestId('acro-field-editable-anlN.kz110'))
    fireEvent.click(await screen.findByTestId('acro-sources'))
    expect(await screen.findByText(/Lohn0.pdf/)).toBeTruthy()
    expect(screen.queryByText(/Andere.pdf/)).toBeNull()
    if (count === 2) {
      expect(screen.queryByTestId('acro-receipt-restore')).toBeNull()
      return
    }
    fireEvent.click(await screen.findByTestId('acro-receipt-restore'))
    expect(screen.getByLabelText(/^Direkteingabe Anlage N/).getAttribute('value')).toBe('52000,15')
    expect(save).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('Direkt speichern'))
    await waitFor(() => expect(save).toHaveBeenCalledWith('anlN.kz110', '52000,15', expect.anything()))
  })

  it('edits inside the field on the page and saves when it loses focus', async () => {
    const save = vi.fn<SaveAcroField>().mockResolvedValue({ kind: 'cleared' })
    expert(save)
    fireEvent.click(await screen.findByTestId('acro-field-editable-anlN.kz110'))
    const inline = await screen.findByLabelText('Formularfeld Anlage N · Zeile 5 (Kz 110 Bruttoarbeitslohn) bearbeiten')
    fireEvent.change(inline, { target: { value: '' } })
    fireEvent.blur(inline)
    await waitFor(() => expect(save).toHaveBeenCalledWith('anlN.kz110', '', expect.anything()))
    expect((await screen.findByTestId('acro-save-feedback')).textContent).toBe('Wert entfernt, das Feld ist wieder offen.')
  })

  it('names the sources of a computed field and offers no input for it', async () => {
    expert(vi.fn())
    fireEvent.click(await screen.findByTestId('acro-field-computed-anlN.kz320'))
    expect((await screen.findByTestId('acro-derived-hint')).textContent).toBe('Wird berechnet aus: Arbeitsmittel (Einzelposten). Ändere die Einzelposten in der Eingabemaske.')
    expect(screen.queryByText('Direkt speichern')).toBeNull()
  })

  it('says that a field outside the allow-list is changed in its mask', async () => {
    expert(vi.fn())
    fireEvent.click(await screen.findByLabelText(/Hauptvordruck ESt 1 A · religion/))
    expect(await screen.findByText('Dieses Feld änderst du in der Eingabemaske.')).toBeTruthy()
  })

  it('edits a text field with a text keyboard and a text placeholder', async () => {
    expert(vi.fn(), { initialForm: 'est-1-a' })
    fireEvent.click(await screen.findByTestId('acro-field-editable-est1a.wohnort'))
    const input = (await screen.findByLabelText('Direkteingabe Hauptvordruck ESt 1 A · wohnort')) as HTMLInputElement
    expect(input.placeholder).toBe('Text eingeben')
    expect(input.getAttribute('inputmode')).toBe('text')
  })

  it('keeps the first copy and its draft visible until discard is explicit', async () => {
    const save = vi.fn<SaveAcroField>()
    renderViewer({
      onSaveAcroField: save,
      initialForm: 'anlage-kind',
      liveForms: LIVE,
      loader: loaderOf(1, [{ fieldName: 'anlKind.vorname', rect: [10, 700, 110, 720] }]),
    })
    fireEvent.click(await screen.findByTestId('acro-field-editable-anlKind.vorname'))
    const input = await screen.findByLabelText(/^Direkteingabe .*Kind/)
    fireEvent.change(input, { target: { value: 'Geändert' } })
    expect(screen.getAllByDisplayValue('Geändert').length).toBeGreaterThan(0)
    const copies = screen.getByTestId('acro-copies').querySelectorAll('[role="button"], button')
    fireEvent.click(copies[1]!)
    expect(screen.getAllByDisplayValue('Geändert').length).toBeGreaterThan(0)
    fireEvent.click(screen.getByText('Änderungen verwerfen'))
    await waitFor(() => expect(screen.queryByDisplayValue('Geändert')).toBeNull())
    expect(save).not.toHaveBeenCalled()
  })
})
