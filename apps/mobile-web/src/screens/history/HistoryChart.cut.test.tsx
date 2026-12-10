// A bar cut at the axis says so in words under the chart; a chart without one stays silent.
import { describe, expect, it } from 'vitest'
import { screen } from '@testing-library/react'
import { renderWithQuery } from '../../../test/test-render'
import { HistoryChart } from './HistoryChart'
import type { ChartModel } from './historyChartModel'

const model = (clipped?: readonly number[]): ChartModel => ({
  metric: 'erstattung',
  unit: 'euro',
  min: -2000,
  max: 1000,
  ticks: [-2000, -1000, 0, 1000],
  columns: [
    { year: 2023, kind: 'refund', value: 600, declared: null, label: '+600 €', cutLabel: null },
    { year: 2024, kind: 'refund', value: -45_600, declared: null, label: '−45.600 €', cutLabel: null },
  ],
  filingTypeChanges: [],
  ...(clipped ? { clipped } : {}),
})

describe('a cut bar', () => {
  it('is explained under the chart', () => {
    renderWithQuery(<HistoryChart model={model([2024])} selectedYear={2023} onSelectYear={() => {}} accessibilityLabel="Erstattung" height={230} testID="chart" />)
    expect(screen.getByTestId('chart-gekuerzt').textContent).toBe('Ein Balken ist gekürzt, damit die anderen Jahre lesbar bleiben. Sein Betrag steht am Balken.')
  })

  it('no note where every bar fits the axis', () => {
    renderWithQuery(<HistoryChart model={model()} selectedYear={2023} onSelectYear={() => {}} accessibilityLabel="Erstattung" height={230} testID="chart" />)
    expect(screen.queryByTestId('chart-gekuerzt')).toBeNull()
  })
})
