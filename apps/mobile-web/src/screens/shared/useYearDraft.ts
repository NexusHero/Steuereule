import { asCents, asRappen, type AttendanceRecord, type MonthlyPlan, type OfficeLetter } from '@steuereule/core'
import type { YearDraftDtoPayload } from '@steuereule/api-client'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { getYearDraftControllerGetQueryKey, useYearDraftControllerGet, useYearDraftControllerPut } from '@steuereule/api-client'
import { useApiFailureMessage } from '../../net/apiFailure'
import { APP_NS } from '../../i18n/resources'

type DraftByArea = {calendar:AttendanceRecord;plan:MonthlyPlan;letter:OfficeLetter|null}
type DraftArea = keyof DraftByArea
const decode: { [K in DraftArea]: (value:NonNullable<YearDraftDtoPayload>)=>DraftByArea[K] | undefined } = {
  calendar: data => 'days' in data ? data : undefined,
  letter: data => 'office' in data ? data : undefined,
  plan: data => 'income' in data ? {
    saved: asCents(data.saved),
    rates: data.rates.map(r => ({due:r.due,paid:asCents(r.paid),set:asCents(r.set)})),
    income: data.income.map(r => ({...r,pay:'cent' in r.pay ? {cent:asCents(r.pay.cent)} : {...r.pay,rappen:asRappen(r.pay.rappen)}})),
  } : undefined,
}
/** Mount with a key for the person, tax year and section. An edit stays bound to its starting revision. */
export function useYearDraft<K extends DraftArea>(year:number, person:'A'|'B', area:K, empty:DraftByArea[K]) {
  type T = DraftByArea[K]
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
  const parsed = latest?.payload ? decode[area](latest.payload) : empty
  const data:T = edit ? edit.data : parsed ?? empty
  function change(updated: T) {
    if (revision !== undefined && !writing.current) setEdit({ data: updated, revision })
  }
  async function save(next: T | null = data) {
    if (stale || parsed === undefined || revision === undefined || query.isError || writing.current) return false
    writing.current = true
    try {
      setError('')
      const response = await write.mutateAsync({ jahr: year, area, params, data: { revision, payload: next } })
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
    blocked: query.isError || parsed === undefined || stale || write.isPending, unavailable: query.isError,
    error: stale || parsed === undefined ? t('decisions.stale') : query.isError ? message(query.error) : error,
  }
}
