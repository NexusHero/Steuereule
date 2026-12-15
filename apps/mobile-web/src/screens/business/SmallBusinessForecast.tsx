import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Feld, Input } from '@steuereule/ui'
import { checkSmallBusiness } from '@steuereule/core'
import type { SmallBusinessCheckDto } from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { Note } from './BusinessFrame'
import { eurosToCents, plainEuro } from './businessKit'

/** Through 2024 the current year is a forecast. A comparison does not change the declared VAT regime. */
export function SmallBusinessForecast({ year, start, check }: {
  readonly year: number
  readonly start: string | null
  readonly check: SmallBusinessCheckDto
}) {
  const { t: tr } = useTranslation(APP_NS)
  const [input, setInput] = useState('')
  const cents = input.trim() ? eurosToCents(input) : null
  const projected = cents !== null && cents >= 0 ? cents / 100 : null
  const firstMonth = start && start.startsWith(year + '-') ? Number(start.slice(5, 7)) : 0
  // Only test the current limit here. The preceding year is checked separately against the books.
  const result = projected === null || (check.foundingYear && !firstMonth) ? null : checkSmallBusiness({
    year, currentYearTurnoverEur: projected, priorYearTurnoverEur: 0,
    ...(check.foundingYear ? { founding: { monthsActive: 13 - firstMonth } } : {}),
  })
  return <>
    <Note>{tr('business.ust.prognoseHinweis', { year, actual: plainEuro(check.turnoverEur) })}</Note>
    <Feld label={tr('business.ust.prognose')}>
      <Input type="numeric" value={input} onChange={setInput} accessibilityLabel={tr('business.ust.prognose')} testID="ust-prognose" />
    </Feld>
    <Note testID="ust-vergleich">{result ? tr(result.eligible ? 'business.ust.unter' : 'business.ust.ueber', {
      limit: plainEuro(result.currentYearLimitEur), forecast: plainEuro(projected!),
    }) : tr('business.ust.prognoseOffen')}</Note>
  </>
}
