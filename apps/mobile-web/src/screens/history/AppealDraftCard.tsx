import { useTranslation } from 'react-i18next'
import { appealDraft, todayIso, type AppealDraftPosition } from '@steuereule/core'
import { APP_NS } from '../../i18n/resources'
import { LetterDraftCard } from '../shared/LetterDraftCard'

export interface AppealDraftCardProps {
  readonly taxYear: number
  readonly assessmentDate: string
  /** What the Bescheid recognised to the user's disadvantage. */
  readonly positions: readonly AppealDraftPosition[]
  readonly testID: string
}

/**
 * „Einspruch-Entwurf“ under the Abgleich: the letter with the differing positions filled in, to copy
 * or to take along as a text file. A template: name, addresses, tax number and the reasons are the
 * user's to add, and so is the decision to object.
 */
export function AppealDraftCard({ taxYear, assessmentDate, positions, testID }: AppealDraftCardProps) {
  const { t: tr } = useTranslation(APP_NS)
  if (positions.length === 0) return null
  return (
    <LetterDraftCard
      title={tr('verlauf.einspruchEntwurf.titel')}
      hint={tr('verlauf.einspruchEntwurf.hinweis')}
      letter={appealDraft({ taxYear, assessmentDate, today: todayIso(), positions })}
      fileName={`einspruch-${taxYear}`}
      testID={testID}
    />
  )
}
