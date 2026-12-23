import { checkIban, toIsoDate } from '@steuereule/core'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { getPrintoutControllerCheckQueryKey, getPrintoutControllerLiveValuesQueryKey, getTaxEstimateControllerGetQueryKey, isApiError, useMasterDataControllerRead, useMasterDataControllerSave } from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { useApiFailureMessage } from '../../net/apiFailure'
import { triggerSaveErrorHaptic } from '../../forms/saveFeedback'
import { prefillCity } from '../shared/postalCodePrefill'
import { useConflictResolution } from './useConflictResolution'
import { compareDraft, decide, type Comparison } from './mergeDraft'
import { toDraft, zuPutDto, type MasterDataDraft } from '../../household/masterDataMapping'

function autosaveIssue(draft: MasterDataDraft) {
  const iban = checkIban(draft.iban)
  if (iban === 'incomplete' || iban === 'invalid') return 'iban'
  if (draft.plz && !/^\d{5}$/.test(draft.plz.trim())) return 'plz'
  if (draft.geburtsdatum.trim() && !toIsoDate(draft.geburtsdatum.trim())) return 'geburtsdatum'
  if (draft.familienstandSeit.trim() && !toIsoDate(draft.familienstandSeit.trim())) return 'familienstandSeit'
  if (draft.religion !== null && !draft.religionConsent) return 'religion'
  return null
}

export function useMasterDataEditor(taxYear: number, returnToCheck?: () => void) {
  const { t } = useTranslation(APP_NS)
  const revision = useRef(0)
  const queryClient = useQueryClient()
  const query = useMasterDataControllerRead()
  const save = useMasterDataControllerSave()
  const [draft, setDraft] = useState<MasterDataDraft | null>(null)
  const [message, setMessage] = useState<{ kind: 'ok' | 'fehler'; text: string; automatic?: boolean } | null>(null)
  const [cityPrefill, setCityPrefill] = useState<string | null>(null)
  // NM-10: leaving with unsaved changes asks once instead of dropping them silently.
  const [leaveWarned, setLeaveWarned] = useState(false)
  const failureMessage = useApiFailureMessage()

  // Opt in per open form, never silently carry the choice over to another visit.
  const baseline = useRef<string | undefined>(undefined)
  const original = useRef<MasterDataDraft | null>(null)
  const { previous, comparison, conflict, reviewing, dispatch } = useConflictResolution()
  const [autosave, setAutosave] = useState(false)
  const [newerDraft, setNewerDraft] = useState(false)
  const inFlight = useRef(false)
  const paused = autosave && draft ? autosaveIssue(draft) : null
  const schedule = autosave && draft !== null && !paused && !conflict && query.isSuccess && !!baseline.current && !save.isPending && !message
  const saveLatest = useEffectEvent(() => {
    if (schedule) submit(true)
  })
  useEffect(() => {
    if (!schedule) return
    const timeout = setTimeout(saveLatest, 1200)
    return () => clearTimeout(timeout)
  }, [draft, schedule])

  if (!query.data) return { query, editor: null }

  const status = query.data.data
  const form = draft ?? toDraft(status)
  const unsaved = draft !== null
  const leaveOrWarn = (leave: () => void) => {
    if (unsaved && !leaveWarned) {
      setLeaveWarned(true)
      return
    }
    leave()
  }
  const set = (patch: Partial<MasterDataDraft>) => {
    if (!draft) {
      baseline.current = status.revision
      original.current = form
    }
    dispatch({ type: 'edit' })
    setMessage(null)
    setNewerDraft(false)
    setLeaveWarned(false)
    const next = { ...form, ...patch }
    // "12a" typed or pasted into the number belongs in two fields; a Zusatz already there is kept.
    const numberWithSuffix = patch.hausnummer !== undefined ? /^(\d+)\s*([a-zA-Z])$/.exec(patch.hausnummer.trim()) : null
    if (numberWithSuffix && next.hausnummerZusatz.trim() === '') {
      next.hausnummer = numberWithSuffix[1]!
      next.hausnummerZusatz = numberWithSuffix[2]!
    }
    if (patch.plz !== undefined) {
      // #451 slice 3: a postal code with one place fills the Ort; a typed Ort is never overwritten.
      const { city, prefill } = prefillCity({ plz: next.plz, city: next.wohnort, lastPrefill: cityPrefill })
      next.wohnort = city
      setCityPrefill(prefill)
    }
    revision.current++
    setDraft(next)
  }

  function submit(automatic = false) {
    // Art. 9 DSGVO: a religion without the consent is not sent; everything else is saved anyway (real-data run),
    // and the stored religion, consented before, stays.
    const religionWaits = form.religion !== null && !form.religionConsent
    const sent = religionWaits ? { ...form, religion: status.religion, religionConsent: status.religion !== null } : form
    if (inFlight.current || conflict) return
    setNewerDraft(false)
    dispatch({ type: 'reset' })
    inFlight.current = true
    const submitted = revision.current
    const version = draft ? baseline.current : status.revision
    save.mutate(
      { data: { ...zuPutDto(sent), ...(version ? { revision: version } : {}) } },
      {
        onSettled: () => { inFlight.current = false },
        onSuccess: (response) => {
          original.current = toDraft(response.data)
          baseline.current = response.data.revision
          queryClient.setQueryData(query.queryKey, response)
          if (submitted !== revision.current) {
            setNewerDraft(true)
            return
          }
          setDraft(religionWaits ? { ...toDraft(response.data), religion: form.religion, religionConsent: false } : null)
          setLeaveWarned(false)
          // The PUT already returned the current master data. Only refresh its projections.
          for (const key of [getPrintoutControllerCheckQueryKey, getPrintoutControllerLiveValuesQueryKey, getTaxEstimateControllerGetQueryKey]) {
            void queryClient.invalidateQueries({ queryKey: key(taxYear) })
          }
          if (religionWaits) triggerSaveErrorHaptic()
          else if (!automatic && returnToCheck) returnToCheck()
          setMessage(religionWaits ? { kind: 'fehler', automatic, text: t('stammdaten.ohneReligion') } : { kind: 'ok', automatic, text: t('stammdaten.gespeichert') })
        },
        onError: (error) => {
          // NM-07: a 400 names the inputs, a dropped connection the connection; 401/429/500 say what they are.
          triggerSaveErrorHaptic()
          if (isApiError(error) && error.status === 409) {
            if (!draft && submitted === revision.current) {
              setDraft(form)
              original.current = form
            }
            dispatch({ type: 'conflict' })
            setAutosave(false)
            setMessage(null)
            return
          }
          setMessage({
            automatic,
            kind: 'fehler',
            text: failureMessage(error, { validation: t('stammdaten.saveError.validation'), offline: t('stammdaten.saveError.network') }),
          })
        },
      },
    )
  }

  function apply(next: Comparison, undo: typeof previous = null) {
    dispatch({ type: 'compare', next, previous: undo })
    if (next.disputed.length > 0) return
    baseline.current = next.version
    original.current = next.remote
    setDraft(next.draft)
    setCityPrefill(null)
    setLeaveWarned(false)
    setMessage(null)
  }

  async function reload(mode: 'compare' | 'discard') {
    setMessage(null)
    const before = revision.current
    const result = await query.refetch()
    if (before !== revision.current) {
      setMessage({ kind: 'fehler', text: t('stammdaten.compareAgain') })
      return
    }
    if (!result.isSuccess || !result.data.data.revision) {
      setMessage({ kind: 'fehler', text: t('stammdaten.reloadFailed') })
      return
    }
    if (mode === 'compare') {
      if (!original.current) {
        setMessage({ kind: 'fehler', text: t('stammdaten.reloadFailed') })
        return
      }
      apply(compareDraft(original.current, form, toDraft(result.data.data), result.data.data.revision))
      return
    }
    setDraft(null)
    dispatch({ type: 'reset' })
    setNewerDraft(false)
    setMessage(null)
    setLeaveWarned(false)
    setCityPrefill(null)
  }

  function choose(source: 'local' | 'remote') {
    if (!comparison || !original.current) return
    apply(decide(comparison, source), { choice: comparison, base: original.current, version: baseline.current, local: form })
  }

  function undoChoice() {
    if (!previous || inFlight.current) return
    original.current = previous.base
    baseline.current = previous.version
    setDraft(previous.local)
    dispatch({ type: 'undo' })
    setAutosave(false)
    setMessage(null)
  }

  const notice = reviewing ? { kind: 'review' as const, text: t('stammdaten.merged') }
    : newerDraft && !autosave ? { kind: 'fehler' as const, text: t('stammdaten.newerDraft') } : message
  return { query, editor: { conflict, comparison, choose, undoChoice: previous ? undoChoice : null, reload, autosave, setAutosave, unsaved, paused, status, form, set, message: notice, leaveWarned, leaveOrWarn, cityPrefill, setCityPrefill, submit: () => submit(), saving: save.isPending } }
}
