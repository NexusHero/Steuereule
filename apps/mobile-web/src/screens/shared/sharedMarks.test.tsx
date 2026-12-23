import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import * as ReactNative from 'react-native'
import { Text } from 'react-native'
import { ThemeProvider } from '@steuereule/ui'
import { EvenGrid } from '../cockpit/EvenGrid'
import { Bullet, DisclosureLabel } from '../../icons/Glyphs'
import { BackButton, BackButtonSpacer, InsideSheetContext } from './BackButton'
import { AccountWallCard } from './AccountWallCard'

function windowWidth(width: number) {
  vi.spyOn(ReactNative, 'useWindowDimensions').mockReturnValue({ width, height: 900, scale: 1, fontScale: 1 } as ReactNative.ScaledSize)
}

const inTheme = (node: React.ReactNode) => render(<ThemeProvider mode="light">{node}</ThemeProvider>)

const cells = (n: number) => Array.from({ length: n }, (_, i) => <Text key={i} testID={`cell-${i}`}>{`Zelle ${i}`}</Text>)

/** The rows of an EvenGrid: the grid's children, each with its cells (empty padding cells included). */
function rowsOf(testID: string): number[] {
  const grid = screen.getByTestId(testID)
  return Array.from(grid.children).map((row) => row.children.length)
}

afterEach(() => vi.restoreAllMocks())

describe('EvenGrid (design audit #682): every row has the same number of cells', () => {
  it('stacks one per row on a phone', () => {
    windowWidth(375)
    inTheme(<EvenGrid columns={{ m: 2, l: 3 }} testID="grid">{cells(3)}</EvenGrid>)
    expect(rowsOf('grid')).toEqual([1, 1, 1])
  })

  it('pads the last row on a tablet so a lone item keeps the others’ width', () => {
    windowWidth(900)
    inTheme(<EvenGrid columns={{ m: 2, l: 3 }} testID="grid">{cells(3)}</EvenGrid>)
    expect(rowsOf('grid')).toEqual([2, 2])
    expect(screen.getAllByText(/^Zelle /)).toHaveLength(3)
  })

  it('falls back to the tablet count on a wide screen without its own, and skips a child left false', () => {
    windowWidth(1440)
    inTheme(
      <EvenGrid columns={{ m: 2 }} testID="grid">
        {cells(3)}
        {false}
      </EvenGrid>,
    )
    expect(rowsOf('grid')).toEqual([2, 2])
  })

  it('renders without a testID and with no columns given', () => {
    windowWidth(1440)
    const { container } = inTheme(<EvenGrid columns={{}}>{cells(2)}</EvenGrid>)
    expect(container.querySelectorAll('[data-testid^="cell-"]')).toHaveLength(2)
  })
})

describe('Glyphs (design audit #682): marks are line icons, not typed characters', () => {
  it('a closed disclosure points the given way and an open one up; no typed chevron', () => {
    const { rerender } = inTheme(
      <DisclosureLabel open={false} closedDirection="right" style={{ fontSize: 14 }} testID="fold">
        Mehr
      </DisclosureLabel>,
    )
    expect(screen.getByTestId('fold').textContent).toBe('Mehr')
    rerender(
      <ThemeProvider mode="light">
        <DisclosureLabel open style={{ color: '#123456' }}>
          Weniger
        </DisclosureLabel>
      </ThemeProvider>,
    )
    expect(screen.getByText('Weniger')).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/[▾▸▴]/)
  })

  it('a bullet draws a dot beside the text, with or without a set colour and line height', () => {
    inTheme(
      <>
        <Bullet style={{ color: '#123456', lineHeight: 24 }} testID="b1">
          Erster Punkt
        </Bullet>
        <Bullet style={{}}>Zweiter Punkt</Bullet>
      </>,
    )
    expect(screen.getByTestId('b1').textContent).toBe('Erster Punkt')
    expect(document.body.textContent).not.toContain('•')
  })
})

describe('BackButton (design audit #682): one way out of a sheet', () => {
  it('shows outside a sheet and gives way to the sheet’s own close inside one', () => {
    const onPress = vi.fn()
    const { rerender } = inTheme(
      <>
        <BackButton accessibilityLabel="Zurück" onPress={onPress} testID="zurueck" />
        <BackButtonSpacer />
      </>,
    )
    expect(screen.getByTestId('zurueck')).toBeTruthy()
    rerender(
      <ThemeProvider mode="light">
        <InsideSheetContext.Provider value>
          <BackButton accessibilityLabel="Zurück" onPress={onPress} testID="zurueck" />
          <BackButtonSpacer />
        </InsideSheetContext.Provider>
      </ThemeProvider>,
    )
    expect(screen.queryByTestId('zurueck')).toBeNull()
  })

  it('a step back to the previous question stays inside a sheet, whose close does not do that', () => {
    inTheme(
      <InsideSheetContext.Provider value>
        <BackButton accessibilityLabel="Zurück" onPress={() => undefined} stepsBack testID="schritt-zurueck" />
      </InsideSheetContext.Provider>,
    )
    expect(screen.getByTestId('schritt-zurueck')).toBeTruthy()
  })

  it('renders without a testID', () => {
    inTheme(<BackButton accessibilityLabel="Zurück" onPress={() => undefined} />)
    expect(screen.getByLabelText('Zurück')).toBeTruthy()
  })
})

describe('AccountWallCard (design audit #682): one wall for every tab', () => {
  it('shows the title as a heading, the body and the buttons, with or without a testID', () => {
    inTheme(
      <>
        <AccountWallCard title="Konto nötig" body="Dafür brauchst du ein Konto." variant="ai" testID="wand">
          <Text>Konto anlegen</Text>
        </AccountWallCard>
        <AccountWallCard title="Zweite Wand" body="Ohne testID.">
          <Text>Einloggen</Text>
        </AccountWallCard>
      </>,
    )
    expect(screen.getByTestId('wand').textContent).toContain('Konto anlegen')
    expect(screen.getByRole('heading', { name: 'Zweite Wand' })).toBeTruthy()
  })
})
