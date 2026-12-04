import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, screen } from '@testing-library/react'
import { Text } from 'react-native'
import { renderInApp } from '../../../test/test-render'
import { NativeGates } from './NativeGates'
import { reportUpdateRequired, resetUpdateRequired } from './updateRequired'

const connectivity = vi.hoisted(() => ({ online: true }))
vi.mock('./useConnectivity', () => ({ useConnectivity: () => connectivity.online }))

afterEach(() => {
  connectivity.online = true
  resetUpdateRequired()
})

describe('the native gates', () => {
  it('shows the app alone while online and up to date', () => {
    renderInApp(
      <NativeGates native>
        <Text>app</Text>
      </NativeGates>,
    )
    expect(screen.getByText('app')).toBeTruthy()
    expect(screen.queryByTestId('offline-hinweis')).toBeNull()
    expect(screen.queryByTestId('update-erforderlich')).toBeNull()
  })

  it('blocks with a notice when offline and keeps the app mounted underneath', () => {
    connectivity.online = false
    renderInApp(
      <NativeGates native>
        <Text>app</Text>
      </NativeGates>,
    )
    expect(screen.getByTestId('offline-hinweis')).toBeTruthy()
    expect(screen.getByText('Keine Verbindung')).toBeTruthy()
    expect(screen.getByText('app')).toBeTruthy()
  })

  it('blocks with "Update nötig" once the API refused the version', () => {
    renderInApp(
      <NativeGates native>
        <Text>app</Text>
      </NativeGates>,
    )
    act(() => reportUpdateRequired())
    expect(screen.getByTestId('update-erforderlich')).toBeTruthy()
    expect(screen.getByText('Update nötig')).toBeTruthy()
  })

  it('names the update before the missing connection when both apply', () => {
    connectivity.online = false
    reportUpdateRequired()
    renderInApp(
      <NativeGates native>
        <Text>app</Text>
      </NativeGates>,
    )
    expect(screen.getByTestId('update-erforderlich')).toBeTruthy()
    expect(screen.queryByTestId('offline-hinweis')).toBeNull()
  })
})

describe('in a browser', () => {
  it('renders the children alone, whatever the gates say', () => {
    connectivity.online = false
    reportUpdateRequired()
    renderInApp(
      <NativeGates native={false}>
        <Text>app</Text>
      </NativeGates>,
    )
    expect(screen.getByText('app')).toBeTruthy()
    expect(screen.queryByTestId('offline-hinweis')).toBeNull()
    expect(screen.queryByTestId('update-erforderlich')).toBeNull()
  })
})
