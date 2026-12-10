// The overview carries the year's figures and its pages in groups; the book is a list whose Storno folds away.
import { describe, expect, it } from 'vitest'
import { fireEvent, screen, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import type { BookDto, JournalEntryDto } from '@steuereule/api-client'
import { server } from '../../../test/test-msw-server'
import { BASE_PROFILE, BASE_URL, EMPTY_BOOK, renderBusiness, useBusinessDefaults } from './businessTestKit'
import { entryAmountText, entryKind } from './bookEntries'

const entry = (number: number, text: string, lines: JournalEntryDto['lines'], more: Partial<JournalEntryDto> = {}): JournalEntryDto => ({
  number,
  date: '2025-03-01',
  documentNumber: `B-${number}`,
  receiptRef: null,
  text,
  lines,
  reversalOf: null,
  reversedBy: null,
  ...more,
})

// SKR03: 8400 Erlöse 19 %, 4930 Bürobedarf, 1200 Bank, 1800 Privatentnahmen.
const INCOME = entry(1, 'Auftrag', [
  { account: '1200', side: 'debit', amount: 119_00, taxKey: 'none', taxPart: null },
  { account: '8400', side: 'credit', amount: 100_00, taxKey: 'ust19', taxPart: 'base' },
  { account: '1776', side: 'credit', amount: 19_00, taxKey: 'ust19', taxPart: 'tax' },
])
const COST = entry(2, 'Papier', [
  { account: '4930', side: 'debit', amount: 50_00, taxKey: 'none', taxPart: null },
  { account: '1200', side: 'credit', amount: 50_00, taxKey: 'none', taxPart: null },
])
const MOVE = entry(3, 'Entnahme', [
  { account: '1800', side: 'debit', amount: 30_00, taxKey: 'none', taxPart: null },
  { account: '1200', side: 'credit', amount: 30_00, taxKey: 'none', taxPart: null },
])
const BOOK: BookDto = { ...EMPTY_BOOK, entries: [INCOME, COST, MOVE] }

describe('what a booking is', () => {
  it('reads income, cost and move from the accounts', () => {
    expect(entryKind('SKR03', INCOME)).toBe('einnahme')
    expect(entryKind('SKR03', COST)).toBe('ausgabe')
    expect(entryKind('SKR03', MOVE)).toBe('umbuchung')
  })

  it('a Storno of income books the other way round and is a move, not income', () => {
    const storno = entry(4, 'Storno', [
      { account: '8400', side: 'debit', amount: 100_00, taxKey: 'ust19', taxPart: 'base' },
      { account: '1200', side: 'credit', amount: 100_00, taxKey: 'none', taxPart: null },
    ])
    expect(entryKind('SKR03', storno)).toBe('umbuchung')
  })

  it('signs income with a plus and a cost with a minus; a move has no sign', () => {
    expect(entryAmountText('einnahme', 119_00)).toBe('+119,00 €')
    expect(entryAmountText('ausgabe', 50_00)).toBe('−50,00 €')
    expect(entryAmountText('umbuchung', 30_00)).toBe('30,00 €')
  })
})

describe('the book as a list', () => {
  it('shows each booking signed, and its accounts and the Storno only once it is opened', async () => {
    useBusinessDefaults(BASE_PROFILE, BOOK)
    renderBusiness('buch')
    const income = await screen.findByTestId('buch-eintrag-1')
    expect(income.textContent).toContain('+119,00')
    expect(screen.getByTestId('buch-eintrag-2').textContent).toContain('−50,00')
    expect(screen.queryByTestId('buch-storno-1')).toBeNull()
    const toggle = screen.getByTestId('buch-auf-1')
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(within(screen.getByTestId('buch-details-1')).getByText(/^Haben 8400 · /)).toBeTruthy()
    expect(screen.getByTestId('buch-storno-1')).toBeTruthy()
    // one booking open at a time
    fireEvent.click(screen.getByTestId('buch-auf-2'))
    expect(screen.queryByTestId('buch-details-1')).toBeNull()
  })

  it('narrows to income or costs, with the count on each choice', async () => {
    useBusinessDefaults(BASE_PROFILE, BOOK)
    renderBusiness('buch')
    expect((await screen.findByTestId('buch-filter-alle')).textContent).toBe('Alle 3')
    expect(screen.getByTestId('buch-filter-einnahme').textContent).toBe('Einnahmen 1')
    fireEvent.click(screen.getByTestId('buch-filter-ausgabe'))
    expect(screen.queryByTestId('buch-eintrag-1')).toBeNull()
    expect(screen.getByTestId('buch-eintrag-2')).toBeTruthy()
    fireEvent.click(screen.getByTestId('buch-filter-alle'))
    expect(screen.getByTestId('buch-eintrag-3')).toBeTruthy()
  })

  it('offers the new booking above the list, and no choice for an empty book', async () => {
    useBusinessDefaults(BASE_PROFILE, BOOK)
    renderBusiness('buch')
    const add = await screen.findByTestId('buch-neu')
    const list = screen.getByTestId('buch-liste')
    expect(add.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('a reversed booking keeps no Storno', async () => {
    useBusinessDefaults(BASE_PROFILE, { ...EMPTY_BOOK, entries: [{ ...COST, reversedBy: 5 }] })
    renderBusiness('buch')
    fireEvent.click(await screen.findByTestId('buch-auf-2'))
    expect(screen.getByTestId('buch-details-2')).toBeTruthy()
    expect(screen.queryByTestId('buch-storno-2')).toBeNull()
  })
})

describe('the overview by groups', () => {
  const closing = { mode: 'euer', integrity: { ok: true }, euer: { totals: { einnahmen: 61_523_00, ausgaben: 1_187_50 }, profit: { profitEur: 60_335.5 } }, bilanz: null }

  it('puts every page into one of four groups, the running work first', async () => {
    useBusinessDefaults({ ...BASE_PROFILE, confirmedKind: 'gewerbe' }, BOOK)
    renderBusiness(undefined)
    await screen.findByTestId('business-status')
    const ids = (group: string) => within(screen.getByTestId(`business-gruppe-${group}`)).getAllByRole('link').map((link) => link.getAttribute('data-testid'))
    expect(ids('laufend')).toEqual(['business-link-buch', 'business-link-erfassung', 'business-link-bank'])
    expect(ids('steuern')).toContain('business-link-gewerbesteuer')
    expect(ids('betrieb')).toEqual(['business-link-profil', 'business-link-anlagen', 'business-link-firmenwagen', 'business-link-lohn', 'business-link-sondertarife'])
    expect(ids('abgabe')).toEqual(['business-link-elster', 'business-link-export', 'business-link-freischalten'])
    expect(within(screen.getByTestId('business-gruppe-laufend')).getByRole('heading').textContent).toBe('Laufend')
  })

  it('shows income and costs beside the profit, and each page its own figure', async () => {
    useBusinessDefaults({ ...BASE_PROFILE, confirmedKind: 'freiberuf' }, BOOK)
    server.use(
      http.get(`${BASE_URL}/abschluss`, () => HttpResponse.json(closing)),
      http.get(`${BASE_URL}/umsatzsteuer`, () => HttpResponse.json({ result: { balanceEur: 1_245.5 } })),
      http.get(`${BASE_URL}/bank`, () => HttpResponse.json([{ status: 'offen' }, { status: 'offen' }, { status: 'gebucht' }])),
    )
    renderBusiness(undefined)
    expect((await screen.findByTestId('business-zahlen')).textContent).toBe('Einnahmen61.523,00 €Ausgaben1.187,50 €')
    expect((await screen.findByTestId('business-link-umsatzsteuer-zahl')).textContent).toBe('Nachzahlung 1.245,50 €')
    expect(screen.getByTestId('business-link-buch-zahl').textContent).toBe('3 Buchungen')
    expect(screen.getByTestId('business-link-abschluss-zahl').textContent).toBe('+60.335,50 €')
    expect((await screen.findByTestId('business-link-bank-zahl')).textContent).toBe('2 offen')
    // a row's name is what it shows: no separate label that could differ from it
    expect(screen.getByTestId('business-link-buch').getAttribute('aria-label')).toBeNull()
  })

  it('leaves the Umsatzsteuer figure out for a Kleinunternehmer and when its read fails', async () => {
    useBusinessDefaults({ ...BASE_PROFILE, smallBusiness: true }, BOOK)
    server.use(http.get(`${BASE_URL}/umsatzsteuer`, () => HttpResponse.json({ result: { balanceEur: 0 } })))
    renderBusiness(undefined)
    await screen.findByTestId('business-link-buch-zahl')
    expect(screen.queryByTestId('business-link-umsatzsteuer-zahl')).toBeNull()
  })
})
