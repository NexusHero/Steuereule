import { screen, within } from '@testing-library/react'

/** Text as a reader sees it: a non-breaking space is a space. */
export const plain = (value: string | null) => (value ?? '').replace(/ /g, ' ')

/** The label-value rows under `testID` as the list a screen reader hears: each item its label and its value. */
export const rowsOf = (testID: string) =>
  within(screen.getByTestId(testID))
    .getAllByRole('listitem')
    .map((row) => Array.from(row.firstElementChild?.children ?? [], (cell) => plain(cell.textContent)))
