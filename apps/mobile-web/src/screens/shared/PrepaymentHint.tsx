import { Text, type TextStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, Card, useTheme } from '@steuereule/ui'
import { usePrepaymentControllerGet, type PrepaymentProposalDto } from '@steuereule/api-client'
import { formatEuro } from '@steuereule/core'
import { APP_NS } from '../../i18n/resources'

export interface PrepaymentHintProps {
  readonly taxYear: number
  /** Offer to enter the notice while there is none (the case has prepayments, or a book). */
  readonly invite: boolean
  readonly onOpen: () => void
  readonly testID?: string
}

/** What the hint has to say: a proposal to adjust, the invitation to enter the notice, or nothing. */
export function usePrepaymentHint(taxYear: number, invite: boolean, enabled = true): PrepaymentProposalDto | { kind: 'mismatch'; paid: number; total: number } | null {
  const state = usePrepaymentControllerGet(taxYear, { query: { enabled } }).data?.data
  if (!enabled || state === undefined) return null
  if (state.paidInInterviewEur !== undefined && state.noticeTotalEur !== undefined) {
    return { kind: 'mismatch', paid: state.paidInInterviewEur, total: state.noticeTotalEur }
  }
  const proposal = state.proposal
  if (proposal.kind === 'reduce' || proposal.kind === 'increase') return proposal
  return invite && proposal.kind === 'open' && proposal.reason === 'no-notice' ? proposal : null
}

/**
 * The hint in the cockpit of the running year and in the book (#652): only when the app proposes to
 * adjust the prepayments, or, with `invite`, to enter the notice it compares. Nothing otherwise; the page
 * itself says why there is no proposal.
 */
export function PrepaymentHint({ taxYear, invite, onOpen, testID = 'vorauszahlungen-hinweis' }: PrepaymentHintProps) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const proposal = usePrepaymentHint(taxYear, invite)
  if (proposal === null) return null
  if (proposal.kind === 'mismatch') {
    return (
      <Card testID={testID}>
        <Text style={{ ...t.type.body, color: t.color.tinte }}>
          {tr('vorauszahlungen.hinweis.abweichung', { jahr: taxYear, bezahlt: formatEuro(proposal.paid), summe: formatEuro(proposal.total) })}
        </Text>
        <Button variant="ghost" onPress={onOpen} testID={`${testID}-oeffnen`}>{tr('vorauszahlungen.hinweis.pruefen')}</Button>
      </Card>
    )
  }
  if (proposal.kind === 'reduce' || proposal.kind === 'increase') {
    const text: TextStyle = { ...t.type.bodyStrong, color: t.color.tinte }
    return (
      <Card variant="default" testID={testID}>
        <Text style={text}>{tr(`vorauszahlungen.hinweis.${proposal.kind}`, { jahr: taxYear, betrag: formatEuro(Math.abs(proposal.differenceEur ?? 0)) })}</Text>
        <Button variant="ghost" onPress={onOpen} testID={`${testID}-oeffnen`}>
          {tr('vorauszahlungen.hinweis.oeffnen')}
        </Button>
      </Card>
    )
  }
  return (
    <Button variant="ghost" onPress={onOpen} testID={`${testID}-eintragen`}>
      {tr('vorauszahlungen.hinweis.eintragen', { jahr: taxYear })}
    </Button>
  )
}
