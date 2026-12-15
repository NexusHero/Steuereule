import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { useHouseholdControllerGet, type HouseholdPersonDto, type HouseholdResponseDto } from '@steuereule/api-client'
import { server } from '../../../test/test-msw-server'
import { HouseholdChildrenSection } from './HouseholdChildrenSection'
import { confirmAction } from '../../../test/test-confirm'
import { renderWithQuery } from '../../../test/test-render'

const person = (over: Partial<HouseholdPersonDto>): HouseholdPersonDto => ({
  personId: 'p1',
  kind: 'child',
  firstName: 'Mila',
  lastName: 'Richter',
  birthDate: '2019-05-12',
  childId: null,
  inThisYear: false,
  fromYear: 2025,
  preselected: true,
  selectable: true,
  asksForEducation: false,
  leftFromYear: null,
  updatedBySelf: true,
  updatedAt: '2026-01-05T10:00:00.000Z',
  ...over,
})

const household = (persons: HouseholdPersonDto[], candidates: HouseholdResponseDto['candidates'] = []): HouseholdResponseDto => ({
  householdUserId: 'user',
  persons,
  candidates,
  partnerLink: null,
})

/**
 * What the household query has loaded, shown next to the section. It observes the same query, so it shows the
 * household in the render in which the section has it.
 */
function LoadedHousehold() {
  const view = useHouseholdControllerGet(2026, { query: { retry: false } }).data?.data
  return view ? <span data-testid="haushalt-geladen">{`${view.persons.length} Personen, ${view.candidates.length} Kandidaten`}</span> : null
}

function renderSection(onChanged = vi.fn(async () => {})) {
  renderWithQuery(<HouseholdChildrenSection taxYear={2026} onChanged={onChanged} />)
  return { onChanged }
}

describe('HouseholdChildrenSection (#452 slice 3)', () => {
  it('does not preselect a likely duplicate but lets a namesake with another birth date stay selected', async () => {
    server.use(http.get('*/v1/steuerjahre/2026/haushalt', () =>
      HttpResponse.json(household([person({}), person({ personId: 'p2', birthDate: '2021-08-03' }),
        person({ personId: 'p3', inThisYear: true, childId: 'k1' })]))))
    renderSection()
    await screen.findByTestId('haushalt-bereits-erfasst')
    await waitFor(() => expect(screen.getByTestId('haushalt-kind-1').getAttribute('aria-checked')).toBe('true'))
    expect(screen.getByTestId('haushalt-kind-0').getAttribute('aria-checked')).toBe('false')
    fireEvent.click(screen.getByTestId('haushalt-kind-0'))
    expect(screen.getByTestId('haushalt-kind-0').getAttribute('aria-checked')).toBe('true')
  })

  it('offers last year’s children preselected and marked „aus 2025“, and takes them over on one click', async () => {
    let body: unknown = null
    server.use(
      http.get('*/v1/steuerjahre/2026/haushalt', () =>
        HttpResponse.json(household([person({}), person({ personId: 'p2', firstName: 'Jonas', birthDate: '1999-03-01', preselected: false })])),
      ),
      http.post('*/v1/steuerjahre/2026/haushalt/kinder/uebernehmen', async ({ request }) => {
        body = await request.json()
        return HttpResponse.json(household([person({ inThisYear: true, childId: 'k1' })]))
      }),
    )
    const { onChanged } = renderSection()
    const mila = await screen.findByTestId('haushalt-kind-0')
    expect(mila.textContent).toContain('aus 2025')
    await waitFor(() => expect(mila.getAttribute('aria-checked')).toBe('true'))
    expect(screen.getByTestId('haushalt-kind-1').getAttribute('aria-checked')).toBe('false')
    await act(async () => {
      fireEvent.click(screen.getByTestId('haushalt-uebernehmen'))
    })
    await waitFor(() => expect(body).toEqual({ personIds: ['p1'] }))
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
  })

  it('asks „Sind das dieselben?“ once and sends the answer', async () => {
    let answered: unknown = null
    server.use(
      http.get('*/v1/steuerjahre/2026/haushalt', () =>
        HttpResponse.json(
          household([], [{ id: 'c1', a: { personId: 'p1', name: 'Mila Richter', birthDate: '2019-05-12' }, b: { personId: 'p2', name: 'Milla Richter', birthDate: '2019-05-12' } }]),
        ),
      ),
      http.post('*/v1/steuerjahre/2026/haushalt/dubletten/c1', async ({ request }) => {
        answered = await request.json()
        return HttpResponse.json(household([]))
      }),
    )
    renderSection()
    expect((await screen.findByTestId('haushalt-dublette')).textContent).toContain('Milla Richter')
    await act(async () => {
      fireEvent.click(screen.getByTestId('haushalt-dublette-nein'))
    })
    await waitFor(() => expect(answered).toEqual({ same: false }))
  })

  it('warns before deleting for good and only deletes after the confirmation', async () => {
    let deletes = 0
    server.use(
      http.get('*/v1/steuerjahre/2026/haushalt', () => HttpResponse.json(household([person({ inThisYear: true, childId: 'k1', updatedBySelf: false })]))),
      http.delete('*/v1/steuerjahre/2026/haushalt/personen/p1', () => {
        deletes += 1
        return HttpResponse.json(household([]))
      }),
    )
    renderSection()
    expect((await screen.findByTestId('haushalt-geaendert-0')).textContent).toContain('geändert von deinem Partner')
    fireEvent.click(screen.getByTestId('haushalt-loeschen-0'))
    expect(screen.getByTestId('rueckfrage-householdDelete-body').textContent).toContain('aus allen Steuerjahren')
    expect(deletes).toBe(0)
    await act(async () => {
      confirmAction('householdDelete')
    })
    await waitFor(() => expect(deletes).toBe(1))
  })

  it('stays out of the way for an empty household', async () => {
    server.use(http.get('*/v1/steuerjahre/2026/haushalt', () => HttpResponse.json(household([]))))
    renderWithQuery(
      <>
        <HouseholdChildrenSection taxYear={2026} onChanged={async () => {}} />
        <LoadedHousehold />
      </>,
    )
    // The section is empty while it loads, too: the absence counts once the empty household is on the screen.
    expect((await screen.findByTestId('haushalt-geladen')).textContent).toBe('0 Personen, 0 Kandidaten')
    expect(screen.queryByTestId('haushalt-kinder')).toBeNull()
    expect(screen.queryByTestId('haushalt-ladefehler')).toBeNull()
  })
})
