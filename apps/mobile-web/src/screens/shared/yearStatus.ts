import type { YearListItemDto } from '@steuereule/api-client'

export function yearStatus(item: YearListItemDto | undefined) {
  const assessed = !item?.withoutAssessment && (item?.kind === 'bescheid' || item?.kind === 'eckjahr')
  const filed = assessed || item?.kind === 'eingereicht' || item?.withoutAssessment === true ||
    item?.filedElsewhere?.answer === 'ja' || ['eingereicht', 'rueckfrage', 'bescheid', 'abgeschlossen', 'extern-erledigt'].includes(item?.status ?? '')
  return { assessed, filed }
}
