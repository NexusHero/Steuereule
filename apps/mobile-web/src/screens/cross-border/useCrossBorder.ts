import { useState, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { type Answers, type EntryQuestionId } from '@steuereule/core'
import {
  useInterviewControllerGetInterview,
  useInterviewControllerPostAnswer,
  useChSalaryCertificateControllerGet,
  useChSalaryCertificateControllerSetField,
  useChSalaryCertificateControllerSetNGre,
  useChSalaryCertificateControllerSetProvision,
  useChSalaryCertificateControllerSetExchangeRate,
  useChSalaryCertificateControllerSetCrossBorderFacts,
  getChSalaryCertificateControllerGetQueryKey,
  getCockpitControllerGetCockpitSummaryQueryKey,
  getInterviewControllerGetInterviewQueryKey,
  getTaxEstimateControllerGetQueryKey,
  type PutNGreDto,
  type PutProvisionDto,
} from '@steuereule/api-client'
import { patchQueue } from '../shared/certificateEdits'
import { usePendingMutations } from '../shared/usePendingMutations'
import { triggerSaveErrorHaptic, watchSaveResult } from '../shared/saveFeedback'
import { useTrackField } from '../shared/useTrackField'
import { classifyApiFailure, useApiFailureMessage } from '../../net/apiFailure'
import { APP_NS } from '../../i18n/resources'

export type SetFieldVars = Parameters<ReturnType<typeof useChSalaryCertificateControllerSetField>['mutate']>[0]
export type SetExchangeRateVars = Parameters<ReturnType<typeof useChSalaryCertificateControllerSetExchangeRate>['mutate']>[0]

/** Reads and writes of the Grenzgänger mask: the CH interview (or the partner's facts) and the Lohnausweis. */
export function useCrossBorder(taxYear: number, forPartner: boolean) {
  const queryClient = useQueryClient()
  const params = forPartner ? ({ person: 'B' } as const) : undefined
  // The user's Grenzgänger questions are interview answers; the partner's are saved with B's mask.
  const interviewQuery = useInterviewControllerGetInterview(taxYear, { eintrag: 'segment-ch' }, { query: { enabled: !forPartner } })
  const salaryCertificateQuery = useChSalaryCertificateControllerGet(taxYear, params)
  const setCrossBorderFacts = useChSalaryCertificateControllerSetCrossBorderFacts()
  const [partnerResidence, setPartnerResidence] = useState<'Deutschland' | 'Schweiz' | null>(null)
  const postAnswer = useInterviewControllerPostAnswer()
  const setField = useChSalaryCertificateControllerSetField()
  const setExchangeRate = useChSalaryCertificateControllerSetExchangeRate()
  const setNGre = useChSalaryCertificateControllerSetNGre()
  const setProvision = useChSalaryCertificateControllerSetProvision()

  const [interviewAnswers, setInterviewAnswers] = useState<Answers>({})
  const [seeded, setSeeded] = useState(false)
  const [edits] = useState(() => new Set<() => boolean>())
  const [queues] = useState(() => ({
    fields: new Map<string, ReturnType<typeof patchQueue<SetFieldVars>>>(),
    rate: patchQueue<SetExchangeRateVars>(),
    provision: patchQueue<PutProvisionDto>(),
    nGre: patchQueue<PutNGreDto>(),
  }))
  const { track, flushThen: finish, saveFailed, saveError, clearSaveError } = usePendingMutations({
    requireSuccess: true,
    flushHeld: () => {
      let valid = true
      for (const commit of edits) if (!commit()) valid = false
      if (!valid) return false
      retryFailed()
      return true
    },
  })
  const trackField = useTrackField(track, clearSaveError)
  const failureMessage = useApiFailureMessage()
  const { t: tr } = useTranslation(APP_NS)
  // WEB-41 / NM-06: an answer that did not stick is said where the question is asked again.
  const [answerError, setAnswerError] = useState<string | null>(null)
  // The CH answers depend on each other (Tage is only reachable after Wohnsitz): posting them in
  // parallel let the second one overtake the first and come back 409 ANSWER_UNREACHABLE.
  const answerQueue = useRef<Promise<unknown>>(Promise.resolve())

  function invalidateCertificate(): void {
    void queryClient.invalidateQueries({ queryKey: getChSalaryCertificateControllerGetQueryKey(taxYear, params) })
    void queryClient.invalidateQueries({ queryKey: getCockpitControllerGetCockpitSummaryQueryKey(taxYear) })
    void queryClient.invalidateQueries({ queryKey: getTaxEstimateControllerGetQueryKey(taxYear) })
  }

  if (!seeded && interviewQuery.isSuccess) {
    setInterviewAnswers(interviewQuery.data.data.answers as Answers)
    setSeeded(true)
  }

  const interviewPending = !forPartner && interviewQuery.isPending
  const interviewFailed = !forPartner && interviewQuery.isError

  function answerForPartner(questionId: EntryQuestionId, value: string) {
    if (questionId === 'ch-wohnsitz') {
      setPartnerResidence(value === 'Schweiz' ? 'Schweiz' : 'Deutschland')
      return
    }
    const residence = partnerResidence ?? 'Deutschland'
    trackField(
      'grenzgaengerfakten',
      watchSaveResult(
        setCrossBorderFacts.mutateAsync({ jahr: taxYear, data: { residence, daysWithoutReturn: Number(value) }, params: { person: 'B' } }),
      ).then(invalidateCertificate),
    )
  }

  function answer(questionId: EntryQuestionId, value: string) {
    const previous = interviewAnswers
    setAnswerError(null)
    setInterviewAnswers((a) => ({ ...a, [questionId]: value }))
    const post = answerQueue.current.then(() => postAnswer.mutateAsync({ jahr: taxYear, data: { questionId, value } }))
    answerQueue.current = post.catch(() => {})
    trackField(
      `antwort:${questionId}`,
      post.then(
        () => {
          invalidateCertificate()
          void queryClient.invalidateQueries({
            queryKey: getInterviewControllerGetInterviewQueryKey(taxYear),
            exact: true,
          })
          void queryClient.invalidateQueries({
            queryKey: getInterviewControllerGetInterviewQueryKey(taxYear, { eintrag: 'segment-ch' }),
            refetchType: 'active',
          })
        },
        (error: unknown) => {
          triggerSaveErrorHaptic()
          setInterviewAnswers(previous)
          setAnswerError(failureMessage(error, { conflict: tr('katalog.conflict'), validation: tr('katalog.conflict') }))
          if (classifyApiFailure(error).kind === 'conflict' || classifyApiFailure(error).kind === 'validation') {
            // The server and the mask disagree about the answers: read the true state again.
            setSeeded(false)
            void interviewQuery.refetch()
          }
          // Rethrown, so leaving the mask waits and stays once (flushThen sees the failure).
          throw error
        },
      ),
    )
  }

  const person = params ? { params } : {}
  const writeField = (vars: SetFieldVars) => setField.mutateAsync({ ...vars, ...person })
  const writeRate = (vars: SetExchangeRateVars) => setExchangeRate.mutateAsync({ ...vars, ...person })
  const writeProvision = (data: PutProvisionDto) => setProvision.mutateAsync({ jahr: taxYear, data, ...person })
  const writeNGre = (data: PutNGreDto) => setNGre.mutateAsync({ jahr: taxYear, data, ...person })

  function save(key: string, operation?: Promise<void>) {
    if (operation) trackField(key, watchSaveResult(operation).then(invalidateCertificate))
  }

  function onSetField(vars: SetFieldVars) {
    const queue = queues.fields.get(vars.feld) ?? patchQueue<SetFieldVars>()
    queues.fields.set(vars.feld, queue)
    save('feld:' + vars.feld, queue.enqueue(vars, writeField))
  }
  const onSetExchangeRate = (vars: SetExchangeRateVars) => save('rate', queues.rate.enqueue(vars, writeRate))
  const onSetProvision = (data: PutProvisionDto) => save('provision', queues.provision.enqueue(data, writeProvision))
  const onSetNGre = (data: PutNGreDto) => save('nGre', queues.nGre.enqueue(data, writeNGre))

  function retryFailed() {
    for (const [id, queue] of queues.fields) save('feld:' + id, queue.retry(writeField))
    save('rate', queues.rate.retry(writeRate))
    save('provision', queues.provision.retry(writeProvision))
    save('nGre', queues.nGre.retry(writeNGre))
  }

  return {
    edits,
    interviewQuery,
    salaryCertificateQuery,
    interviewPending,
    interviewFailed,
    interviewAnswers,
    seeded,
    partnerResidence,
    setPartnerResidence,
    answer,
    answerForPartner,
    onSetField,
    onSetExchangeRate,
    onSetProvision,
    onSetNGre,
    finish,
    saveFailed,
    saveError,
    answerError,
  }
}
