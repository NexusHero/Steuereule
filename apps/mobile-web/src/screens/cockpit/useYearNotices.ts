import type { Answers, FilingObligationFacts } from '@steuereule/core'
import { useWageTaxAllowanceControllerGet, useYearHistoryControllerGet } from '@steuereule/api-client'
import { runningTaxYear } from '../../config/taxYear'

export function useYearNotices(year: number, isSignedIn: boolean, answers: Answers | null) {
  // #650: a recorded § 39a Freibetrag makes the return mandatory (§ 46 Abs. 2 Nr. 4 EStG); a guest has none.
  const allowanceQuery = useWageTaxAllowanceControllerGet(year, { query: { enabled: isSignedIn } })
  const wageTaxAllowance = allowanceQuery.data?.data ?? null
  // A failed read cannot rule the duty out: the banner then says it is not known, never „freiwillig“.
  const deadlineFacts: FilingObligationFacts = { wageTaxAllowance: allowanceQuery.isError ? { mandatoryFiling: 'unklar' } : (wageTaxAllowance?.recorded ?? null) }
  // H5: the deadline banner waits for the answers — whether the deadline binds depends on them — and for the Freibetrag.
  const history = useYearHistoryControllerGet({ query: { enabled: isSignedIn && year < runningTaxYear(), staleTime: 60_000 } })
  const yearItem = history.data?.data.list.find((item) => item.year === year)
  const assessed = isSignedIn && !yearItem?.withoutAssessment && (yearItem?.kind === 'bescheid' || yearItem?.kind === 'eckjahr')
  const filed = isSignedIn && (assessed || yearItem?.kind === 'eingereicht' || yearItem?.withoutAssessment === true ||
    yearItem?.filedElsewhere?.answer === 'ja' || ['eingereicht', 'rueckfrage', 'bescheid', 'abgeschlossen', 'extern-erledigt'].includes(yearItem?.status ?? ''))
  const deadlineAnswers = isSignedIn && allowanceQuery.isPending ? null : answers
  return { deadlineAnswers, deadlineFacts, assessed, filed, wageTaxAllowance }
}
