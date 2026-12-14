import { checkIban, toIsoDate } from '@steuereule/core'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { isApiError, useMasterDataControllerRead, useMasterDataControllerSave } from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { useApiFailureMessage } from '../../net/apiFailure'
import { triggerSaveErrorHaptic } from '../shared/saveFeedback'
import { prefillCity } from '../shared/postalCodePrefill'
import { compareDraft, decide, type Comparison } from './mergeDraft'
import { toDraft, zuPutDto, type MasterDataDraft } from './masterDataMapping'

function autosaveIssue(draft: MasterDataDraft) {
  const iban = checkIban(draft.iban)
  if (iban === 'incomplete' || iban === 'invalid') return 'iban'
  if (draft.plz && !/^\d{5}$/.test(draft.plz.trim())) return 'plz'
  if (draft.geburtsdatum.trim() && !toIsoDate(draft.geburtsdatum.trim())) return 'geburtsdatum'
  if (draft.familienstandSeit.trim() && !toIsoDate(draft.familienstandSeit.trim())) return 'familienstandSeit'
  if (draft.religion !== null && !draft.religionConsent) return 'religion'
  return null
}

export function useMasterDataEditor() {
  const { t } = useTranslation(APP_NS)
  const revision = useRef(0)
  const queryClient = useQueryClient()
  const query = useMasterDataControllerRead()
  const save = useMasterDataControllerSave()
  const [draft, setDraft] = useState<MasterDataDraft | null>(null)
  const [message, setMessage] = useState<{ kind: 'ok' | 'fehler' | 'review'; text: string } | null>(null)
  const [cityPrefill, setCityPrefill] = useState<string | null>(null)
  // NM-10: leaving with unsaved changes asks once instead of dropping them silently.
  const [leaveWarned, setLeaveWarned] = useState(false)
  const failureMessage = useApiFailureMessage()

  // Opt in per open form, never silently carry the choice over to another visit.
  const baseline = useRef<string | undefined>(undefined)
  const original = useRef<MasterDataDraft | null>(null)
  const [previous, setPrevious] = useState<{ choice: Comparison; base: MasterDataDraft; version: string | undefined; local: MasterDataDraft } | null>(null)
  const [comparison, setComparison] = useState<Comparison | null>(null)
  const [conflict, setConflict] = useState(false)
  const [autosave, setAutosave] = useState(false)
  const [newerDraft, setNewerDraft] = useState(false)
  const inFlight = useRef(false)
  const paused = autosave && draft ? autosaveIssue(draft) : null
  const schedule = autosave && draft !== null && !paused && !conflict && query.isSuccess && !!baseline.current && !save.isPending && !message
  const saveLatest = useEffectEvent(() => {
    if (schedule) submit()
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
    setComparison(null)
    setPrevious(null)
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

  function submit() {
    // Art. 9 DSGVO: a religion without the consent is not sent; everything else is saved anyway (real-data run),
    // and the stored religion, consented before, stays.
    const religionWaits = form.religion !== null && !form.religionConsent
    const sent = religionWaits ? { ...form, religion: status.religion, religionConsent: status.religion !== null } : form
    if (inFlight.current || conflict) return
    setNewerDraft(false)
    setPrevious(null)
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
          if (religionWaits) triggerSaveErrorHaptic()
          setMessage(religionWaits ? { kind: 'fehler', text: t('stammdaten.ohneReligion') } : { kind: 'ok', text: t('stammdaten.gespeichert') })
        },
        onError: (error) => {
          // NM-07: a 400 names the inputs, a dropped connection the connection; 401/429/500 say what they are.
          triggerSaveErrorHaptic()
          if (isApiError(error) && error.status === 409) {
            if (!draft && submitted === revision.current) {
              setDraft(form)
              original.current = form
            }
            setConflict(true)
            setAutosave(false)
            setMessage(null)
            return
          }
          setMessage({
            kind: 'fehler',
            text: failureMessage(error, { validation: t('stammdaten.saveError.validation'), offline: t('stammdaten.saveError.network') }),
          })
        },
      },
    )
  }

  function apply(next: Comparison) {
    if (next.disputed.length > 0) {
      setComparison(next)
      return
    }
    baseline.current = next.version
    original.current = next.remote
    setDraft(next.draft)
    setComparison(null)
    setConflict(false)
    setCityPrefill(null)
    setLeaveWarned(false)
    setMessage({ kind: 'review', text: t('stammdaten.merged') })
  }

  async function reload(mode: 'compare' | 'discard') {
    setPrevious(null)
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
      if (original.current) apply(compareDraft(original.current, form, toDraft(result.data.data), result.data.data.revision))
      return
    }
    setDraft(null)
    setComparison(null)
    setConflict(false)
    setNewerDraft(false)
    setMessage(null)
    setLeaveWarned(false)
    setCityPrefill(null)
  }

  function choose(source: 'local' | 'remote') {
    if (!comparison || !original.current) return
    setPrevious({ choice: comparison, base: original.current, version: baseline.current, local: form })
    apply(decide(comparison, source))
  }

  function undoChoice() {
    if (!previous || inFlight.current) return
    original.current = previous.base
    baseline.current = previous.version
    setDraft(previous.local)
    setComparison(previous.choice)
    setConflict(true)
    setAutosave(false)
    setPrevious(null)
    setMessage(null)
  }

  const notice = newerDraft && !autosave ? { kind: 'fehler' as const, text: t('stammdaten.newerDraft') } : message
  return { query, editor: { conflict, comparison, choose, undoChoice: previous ? undoChoice : null, reload, autosave, setAutosave, unsaved, paused, status, form, set, message: notice, leaveWarned, leaveOrWarn, cityPrefill, setCityPrefill, submit, saving: save.isPending } }
}
