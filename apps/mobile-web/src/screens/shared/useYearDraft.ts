import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { getYearDraftControllerGetQueryKey, useYearDraftControllerGet, useYearDraftControllerPut } from '@steuereule/api-client'
import { useApiFailureMessage } from '../../net/apiFailure'
import { APP_NS } from '../../i18n/resources'

type DraftArea = 'calendar' | 'plan' | 'letter'
/** Mount with a key for the person, tax year and section. An edit stays bound to its starting revision. */
export function useYearDraft<T>(year: number, person: 'A' | 'B', area: DraftArea, empty: T) {
  const { t } = useTranslation(APP_NS)
  const client = useQueryClient()
  const message = useApiFailureMessage()
  const params = { person }
  const query = useYearDraftControllerGet(year, area, params, { query: { retry: false } })
  const write = useYearDraftControllerPut()
  const [edit, setEdit] = useState<{ data: T; revision: number } | null>(null)
  const [error, setError] = useState('')
  const writing = useRef(false)
  const latest = query.data?.data
  const revision = edit?.revision ?? latest?.revision
  const stale = edit !== null && edit.revision !== latest?.revision
  const data = edit ? edit.data : latest?.payload ? JSON.parse(latest.payload) as T : empty
  function change(updated: T) {
    if (revision !== undefined && !writing.current) setEdit({ data: updated, revision })
  }
  async function save(next: T | null = data) {
    if (stale || revision === undefined || query.isError || writing.current) return false
    writing.current = true
    try {
      setError('')
      const response = await write.mutateAsync({ jahr: year, area, params, data: { revision, payload: next === null ? null : JSON.stringify(next) } })
      client.setQueryData(getYearDraftControllerGetQueryKey(year, area, params), response)
      setEdit(null)
      return true
    } catch (reason) { setError(message(reason)); return false }
    finally { writing.current = false }
  }
  function reload() {
    setError('')
    setEdit(null)
    void query.refetch()
  }
  return {
    data, change, save, reload, revision, dirty: !!edit, loading: query.isPending, busy: write.isPending,
    blocked: query.isError || stale || write.isPending, unavailable: query.isError,
    error: stale ? t('decisions.stale') : query.isError ? message(query.error) : error,
  }
}
