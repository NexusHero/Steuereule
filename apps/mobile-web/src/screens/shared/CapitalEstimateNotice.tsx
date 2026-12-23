import { Text, type TextStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useCapitalControllerGetMostFavourableCheck, type GuenstigerpruefungDto } from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { InlineLoadFailure } from '../../forms/InlineLoadFailure'

/** One description of the variant already priced. The difference is never added to the balance here. */
export function CapitalEstimateNotice({ dto, style }: { readonly dto: GuenstigerpruefungDto; readonly style: TextStyle }) {
  const { t } = useTranslation(APP_NS)
  if (dto.kind === 'nicht-anwendbar' || !dto.estimateTreatment) return null
  const side = dto.kind !== 'eindeutig' ? 'Neutral' : dto.recommendation === 'persoenlich' ? '' : 'Guenstiger'
  const variant = dto.estimateTreatment === 'abgeltung' ? 'schaetzungAbgeltung' : 'schaetzungQuelle'
  return <Text style={style} testID="kapital-schaetzung">{t(`kapital.guenstigerpruefung.${variant}${side}`)}</Text>
}

export function CapitalEstimateForYear({ year, style }: { readonly year: number; readonly style: TextStyle }) {
  const { t } = useTranslation(APP_NS)
  const query = useCapitalControllerGetMostFavourableCheck(year, undefined, { query: { retry: false } })
  if (query.isError) return <InlineLoadFailure what={t('kapital.guenstigerpruefungLadefehler')} error={query.error} onRetry={() => void query.refetch()} />
  if (query.isFetching || !query.data?.data) return null
  return <CapitalEstimateNotice dto={query.data.data} style={style} />
}
