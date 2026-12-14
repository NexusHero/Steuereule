import { describe, it, expect, vi } from 'vitest'
import { screen, fireEvent } from '@testing-library/react'
import { DateInput, germanDateToIso, isoDateToGerman, maskGermanDate } from './DateInput'
import { renderUi } from '../test-utils'

describe('maskGermanDate', () => {
  it('sets the dots while digits are typed', () => {
    expect(maskGermanDate('1', '')).toBe('1')
    expect(maskGermanDate('12', '1')).toBe('12.')
    expect(maskGermanDate('12.0', '12.')).toBe('12.0')
    expect(maskGermanDate('12.05', '12.0')).toBe('12.05.')
    expect(maskGermanDate('12.05.2018', '12.05.201')).toBe('12.05.2018')
  })

  it('turns eight pasted digits into a date', () => {
    expect(maskGermanDate('12052018', '')).toBe('12.05.2018')
  })

  it('leaves short forms the user typed with their own dots alone', () => {
    expect(maskGermanDate('20.8.', '20.8')).toBe('20.8.')
    expect(maskGermanDate('20.8.2019', '20.8.201')).toBe('20.8.2019')
  })

  it('never puts a dot back while the user deletes', () => {
    expect(maskGermanDate('12', '12.')).toBe('12')
    expect(maskGermanDate('12.05', '12.05.')).toBe('12.05')
  })

  it('drops everything that is not a digit or a dot and stops at ten characters', () => {
    expect(maskGermanDate('12/05-2018', '')).toBe('12.05.2018')
    expect(maskGermanDate('12.05.20189', '12.05.2018')).toBe('12.05.2018')
  })
})

describe('date conversion', () => {
  it('reads a complete German date as ISO, padding single digits, and rejects impossible days', () => {
    expect(germanDateToIso('12.05.2018')).toBe('2018-05-12')
    expect(germanDateToIso('2.9.2019')).toBe('2019-09-02')
    expect(germanDateToIso('31.02.2019')).toBeNull()
    expect(germanDateToIso('12.05.')).toBeNull()
    expect(isoDateToGerman('2018-05-12')).toBe('12.05.2018')
    expect(isoDateToGerman('kaputt')).toBe('')
  })

  it('agrees with the core date module on the edge cases: leap days, leading zeros, whitespace and the other form', () => {
    expect(germanDateToIso('29.02.2024')).toBe('2024-02-29')
    expect(germanDateToIso('29.02.2023')).toBeNull()
    expect(germanDateToIso('29.02.1900')).toBeNull()
    expect(germanDateToIso('29.02.2000')).toBe('2000-02-29')
    expect(germanDateToIso('01.01.0099')).toBe('0099-01-01')
    expect(germanDateToIso(' 05.06.2020 ')).toBe('2020-06-05')
    expect(germanDateToIso('005.06.2020')).toBeNull()
    expect(germanDateToIso('00.06.2020')).toBeNull()
    expect(germanDateToIso('05.13.2020')).toBeNull()
    expect(germanDateToIso('2020-06-05')).toBeNull()
    expect(germanDateToIso('')).toBeNull()
    expect(isoDateToGerman('2024-02-29')).toBe('29.02.2024')
    expect(isoDateToGerman('0099-01-01')).toBe('01.01.0099')
    expect(isoDateToGerman('2020-6-5')).toBe('')
    expect(isoDateToGerman('05.06.2020')).toBe('')
    expect(isoDateToGerman('')).toBe('')
  })

  it('shows no German date for an ISO date that does not exist', () => {
    expect(isoDateToGerman('2023-02-29')).toBe('')
    expect(isoDateToGerman('2020-13-01')).toBe('')
  })
})

describe('DateInput', () => {
  it('reports typed digits with the dots set', () => {
    const onChange = vi.fn()
    renderUi(<DateInput value="" onChange={onChange} calendarLabel="Kalender öffnen" testID="datum" />)
    fireEvent.change(screen.getByTestId('datum'), { target: { value: '12052018' } })
    expect(onChange).toHaveBeenCalledWith('12.05.2018')
  })

  it('offers a calendar whose pick arrives as a German date', () => {
    const onChange = vi.fn()
    renderUi(<DateInput value="" onChange={onChange} calendarLabel="Kalender öffnen" testID="datum" />)
    expect(screen.getByLabelText('Kalender öffnen')).toBeTruthy()
    fireEvent.change(screen.getByTestId('datum-kalender'), { target: { value: '2018-05-12' } })
    expect(onChange).toHaveBeenCalledWith('12.05.2018')
  })

  it('opens the calendar on the date already typed and respects the latest allowed day', () => {
    renderUi(<DateInput value="12.05.2018" onChange={() => {}} calendarLabel="Kalender öffnen" testID="datum" max="2026-12-31" />)
    const calendar = screen.getByTestId('datum-kalender') as HTMLInputElement
    expect(calendar.value).toBe('2018-05-12')
    expect(calendar.getAttribute('max')).toBe('2026-12-31')
    expect(calendar.getAttribute('type')).toBe('date')
  })

  it('never nests the calendar input inside the button (axe nested-interactive)', () => {
    renderUi(<DateInput value="" onChange={() => {}} calendarLabel="Kalender öffnen" testID="datum" />)
    const button = screen.getByLabelText('Kalender öffnen')
    expect(button.querySelector('input')).toBeNull()
    expect(button.contains(screen.getByTestId('datum-kalender'))).toBe(false)
  })

  it('keeps the calendar input out of the tab order and away from screen readers; the button is the way in', () => {
    renderUi(<DateInput value="" onChange={() => {}} calendarLabel="Kalender öffnen" testID="datum" />)
    const calendar = screen.getByTestId('datum-kalender')
    expect(calendar.getAttribute('tabindex')).toBe('-1')
    expect(calendar.getAttribute('aria-hidden')).toBe('true')
  })

  it('opens the themed SteuerEule calendar dialog on button click and picks a date', () => {
    const onChange = vi.fn()
    renderUi(<DateInput value="12.05.2018" onChange={onChange} calendarLabel="Kalender öffnen" testID="datum" />)
    expect(screen.queryByTestId('datum-kalender-dialog')).toBeNull()

    fireEvent.click(screen.getByTestId('datum-kalender-oeffnen'))
    expect(screen.getByTestId('datum-kalender-dialog')).toBeTruthy()
    expect(screen.getByTestId('datum-kalender-titel').textContent).toBe('Mai 2018')

    fireEvent.click(screen.getByTestId('datum-kalender-tag-15'))
    expect(onChange).toHaveBeenCalledWith('15.05.2018')
    expect(screen.queryByTestId('datum-kalender-dialog')).toBeNull()
  })
})

it('controls the format hint independently of the translated label', () => {
  renderUi(<DateInput value="" onChange={() => {}} calendarLabel="Calendar" accessibilityLabel="Date (DD.MM.YYYY)" testID="default-format" />)
  renderUi(<DateInput value="" onChange={() => {}} calendarLabel="Calendar" accessibilityLabel="Date" showFormatHint={false} testID="no-format" />)
  expect(screen.getByTestId('default-format').getAttribute('placeholder')).toBe('TT.MM.JJJJ')
  expect(screen.getByTestId('no-format').getAttribute('placeholder')).toBeNull()
})
