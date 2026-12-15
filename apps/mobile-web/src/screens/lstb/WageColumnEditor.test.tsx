import { afterEach, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { server } from '../../../test/test-msw-server'
import { renderWithQuery } from '../../../test/test-render'
import { WageColumnEditor } from './WageColumnEditor'
import { SocialInsuranceLines } from './SocialInsuranceLines'

const url = '*/v1/steuerjahre/2025/lstb-zeilen'
const regular = { grossCents: 3200010, wageTaxCents: 321045, soliCents: 0 }
const additional = { grossCents: 60199, wageTaxCents: 8100, soliCents: 244, churchCents: 0 }
const stored = { regular, additional, regularClass: 4 }
const input = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const click = (label: string) => fireEvent.click(screen.getByText(label))
const save = () => click('Aufteilung speichern')
afterEach(() => server.resetHandlers())

it('stores integer cents for the selected spouse and shows the persisted split on reopening', async () => {
  const track = vi.fn()
  let body: Record<string, unknown> = {}
  let person: string | null = null
  server.use(http.get(url, () => HttpResponse.json(body)), http.put(url, async ({ request }) => {
    person = new URL(request.url).searchParams.get('person')
    body = await request.json() as Record<string, unknown>
    return HttpResponse.json(body)
  }))
  renderWithQuery(<SocialInsuranceLines taxYear={2025} params={{ person: 'B' }} track={track} />)
  fireEvent.click(await screen.findByText('Steuerklasse VI oder Urlaubskasse aufteilen'))
  await screen.findByText('Aufteilung speichern')
  input(/Steuerklasse 1–5/, '4')
  input(/I–V · 3/, '32.000,10')
  input(/I–V · 4/, '3210.45')
  input(/I–V · 5/, '0')
  input(/Urlaubskasse · 3/, '601,99')
  input(/Urlaubskasse · 4/, '81')
  input(/Urlaubskasse · 5/, '2,44')
  input(/Urlaubskasse · 6/, '0')
  save()
  fireEvent.click(await screen.findByText('Gespeicherte Lohnspalten prüfen'))
  expect(track).toHaveBeenCalledOnce()
  expect(body).toEqual({ wageColumns: stored })
  expect(person).toBe('B')
  expect(screen.getByDisplayValue('32000,10')).toBeTruthy()
  click('Aufteilung entfernen und Jahressummen behalten')
  await screen.findByText('Steuerklasse VI oder Urlaubskasse aufteilen')
  expect(body).toEqual({ wageColumns: null })
})

it('rejects invalid numbers, missing lines, incompatible tax classes and implausible deductions before saving', () => {
  const close = vi.fn()
  const track = vi.fn()
  renderWithQuery(<WageColumnEditor close={close} taxYear={2025} params={undefined} track={track} stored={stored} />)
  for (const bad of ['', '-10', '1e3', '1000000000', '25']) {
    input(/Urlaubskasse · 3/, bad)
    save()
    expect(screen.getByRole('alert')).toBeTruthy()
  }
  input(/Urlaubskasse · 3/, '104')
  input(/Steuerklasse 1–5/, '6')
  save()
  expect(screen.getByRole('alert').textContent).toContain('Steuerklasse')
  input(/I–V · 4/, '')
  save()
  click('Änderungen verwerfen')
  expect(close).toHaveBeenCalledOnce()
  expect(track).not.toHaveBeenCalled()
})

it('preserves the entries on rejection and permits retry without guessing a class or inserting a missing tax', async () => {
  const close = vi.fn()
  const track = vi.fn()
  const body: unknown[] = []
  server.use(http.put(url, async ({ request }) => {
    body.push(await request.json())
    return body.length === 1 ? HttpResponse.json({ details: { wageLine: 5 } }, { status: 400 }) : HttpResponse.json({})
  }))
  renderWithQuery(<WageColumnEditor close={close} taxYear={2025} params={undefined} track={track} stored={stored} />)
  input(/Steuerklasse 1–5/, '')
  save()
  expect((await screen.findByRole('alert')).textContent).toContain('Zeile 5')
  expect(close).not.toHaveBeenCalled()
  input(/I–V · 7/, '11,01')
  save()
  await waitFor(() => expect(close).toHaveBeenCalledOnce())
  expect(body[1]).toEqual({ wageColumns: { regular: { ...regular, spouseChurchCents: 1101 }, additional } })
})
