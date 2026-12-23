// Arbeitstage mask, how it saves: saves run one after another and each sends the form as it is then, leaving
// several fields at once saves once, closing the sheet saves what changed and waits for it, a failed save keeps
// the user here once, and the notice goes once a later save succeeded.
import type { ReactNode } from 'react'
import { describe, it, expect, vi } from 'vitest'
import { act, screen, fireEvent, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { server } from '../../../test/test-msw-server'
import { renderWithQuery } from '../../../test/test-render'
import { LeaveGuardProvider, useLeaveGuardHost, type LeaveGuardHost } from '../../forms/leaveGuard'
import { WorkdaysScreen, type WorkdaysScreenProps } from './WorkdaysScreen'

const URL = '*/v1/steuerjahre/2026/arbeitsweg'
const OK = { inputs: null, workdays: null, commuterAllowance: null }

let sheet: LeaveGuardHost | null = null

/** Stands in for the sheet the mask is shown in: its X / backdrop / Escape run `sheet.guardedLeave`. */
function Sheet({ children }: { readonly children: ReactNode }) {
  const host = useLeaveGuardHost()
  sheet = host
  return <LeaveGuardProvider host={host}>{children}</LeaveGuardProvider>
}

function renderInSheet(props: WorkdaysScreenProps = {}) {
  return renderWithQuery(
    <Sheet>
      <WorkdaysScreen taxYear={2026} {...props} />
    </Sheet>,
  )
}

/** A PUT handler whose answers the test releases one by one. */
function heldPuts(status: () => number = () => 200) {
  const bodies: Record<string, unknown>[] = []
  const release: (() => void)[] = []
  let open = 0
  let maxOpen = 0
  server.use(
    http.put(URL, async ({ request }) => {
      bodies.push((await request.json()) as Record<string, unknown>)
      open += 1
      maxOpen = Math.max(maxOpen, open)
      await new Promise<void>((resolve) => release.push(resolve))
      open -= 1
      return HttpResponse.json(OK, { status: status() })
    }),
  )
  return {
    bodies,
    maxOpen: () => maxOpen,
    releaseNext: async () => {
      await waitFor(() => expect(release.length).toBeGreaterThan(0))
      await act(async () => release.shift()!())
    },
  }
}

describe('saving the Arbeitstage mask', () => {
  it('runs saves one after another, each with the form as it is when it runs', async () => {
    const puts = heldPuts()
    const onDone = vi.fn()
    renderInSheet({ onDone })
    const km = await screen.findByLabelText('Einfache Entfernung in km')

    fireEvent.change(km, { target: { value: '33' } })
    fireEvent.blur(km)
    await waitFor(() => expect(puts.bodies).toHaveLength(1))
    fireEvent.change(km, { target: { value: '44' } })
    fireEvent.click(screen.getByTestId('arbeitstage-weiter'))

    // „Weiter“ waits for the save still on its way.
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(puts.bodies).toHaveLength(1)
    await puts.releaseNext()
    await waitFor(() => expect(puts.bodies).toHaveLength(2))
    expect(onDone).not.toHaveBeenCalled()
    await puts.releaseNext()

    await waitFor(() => expect(onDone).toHaveBeenCalledOnce())
    expect(puts.bodies.map((b) => b.oneWayKm)).toEqual([33, 44])
    expect(puts.maxOpen()).toBe(1)
  })

  it('saves once when several fields are left in quick succession', async () => {
    const puts = heldPuts()
    renderInSheet()
    const vacation = await screen.findByLabelText('Urlaubstage')
    const sick = screen.getByLabelText('Krankheitstage')

    fireEvent.change(vacation, { target: { value: '20' } })
    fireEvent.blur(vacation)
    fireEvent.change(sick, { target: { value: '3' } })
    fireEvent.blur(sick)

    await waitFor(() => expect(puts.bodies).toHaveLength(1))
    expect(puts.bodies[0]).toMatchObject({ vacationDays: 20, sickDays: 3 })
    await puts.releaseNext()
    await new Promise((resolve) => setTimeout(resolve, 60))
    expect(puts.bodies).toHaveLength(1)
  })

  it('closing the sheet saves a field that was not left yet and closes once the save is done', async () => {
    const puts = heldPuts()
    renderInSheet()
    const km = await screen.findByLabelText('Einfache Entfernung in km')
    fireEvent.change(km, { target: { value: '12' } })

    const leave = vi.fn()
    act(() => sheet!.guardedLeave(leave))

    await waitFor(() => expect(puts.bodies.map((b) => b.oneWayKm)).toEqual([12]))
    expect(leave).not.toHaveBeenCalled()
    await puts.releaseNext()
    await waitFor(() => expect(leave).toHaveBeenCalledOnce())
  })

  it('closing the sheet without a change closes at once and saves nothing', async () => {
    const puts = heldPuts()
    renderInSheet()
    await screen.findByLabelText('Einfache Entfernung in km')
    const leave = vi.fn()
    act(() => sheet!.guardedLeave(leave))
    expect(leave).toHaveBeenCalledOnce()
    expect(puts.bodies).toEqual([])
  })

  it('a failed save keeps the sheet open once, says so, and the second try closes it', async () => {
    const puts = heldPuts(() => 500)
    renderInSheet()
    const km = await screen.findByLabelText('Einfache Entfernung in km')
    fireEvent.change(km, { target: { value: '12' } })

    const leave = vi.fn()
    act(() => sheet!.guardedLeave(leave))
    await puts.releaseNext()
    expect(await screen.findByText(/Nicht gespeichert/)).toBeTruthy()
    expect(leave).not.toHaveBeenCalled()

    // The change is still unsaved: the second try sends it again and closes whatever the answer.
    act(() => sheet!.guardedLeave(leave))
    await puts.releaseNext()
    await waitFor(() => expect(leave).toHaveBeenCalledOnce())
    expect(puts.bodies).toHaveLength(2)
  })

  it('the notice goes once a later save succeeded', async () => {
    let status = 500
    const puts = heldPuts(() => status)
    const onDone = vi.fn()
    renderInSheet({ onDone })
    await screen.findByLabelText('Einfache Entfernung in km')

    fireEvent.click(screen.getByTestId('arbeitstage-weiter'))
    await puts.releaseNext()
    expect(await screen.findByText(/Nicht gespeichert/)).toBeTruthy()
    expect(onDone).not.toHaveBeenCalled()

    status = 200
    fireEvent.click(screen.getByTestId('arbeitstage-weiter'))
    await puts.releaseNext()
    await waitFor(() => expect(onDone).toHaveBeenCalledOnce())
    expect(screen.queryByText(/Nicht gespeichert/)).toBeNull()
  })
})
