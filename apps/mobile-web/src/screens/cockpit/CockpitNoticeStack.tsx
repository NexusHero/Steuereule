import { useState, type ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useTheme } from '@steuereule/ui'
import type { AnnexConfirmationDto, CockpitStatusDto } from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { isRunningTaxYear } from '../../config/taxYear'
import { PrepaymentHint, usePrepaymentHint } from '../shared/PrepaymentHint'
import { WageTaxAllowanceNotice } from '../shared/WageTaxAllowanceNotice'
import { YearPreviewHint, useYearPreviewHint } from '../shared/YearPreviewHint'
import { DisclosureLabel } from '../shared/Glyphs'
import { ConfirmationNotice, hasConfirmationNotice } from './CockpitNotices'
import type { WageTaxAllowanceDto } from '@steuereule/api-client'
import type { CockpitEmptyProps } from './cockpitTypes'
import { makeStyles } from './CockpitScreen.styles'

interface CockpitNoticeStackProps
  extends Pick<CockpitEmptyProps, 'year' | 'isSignedIn' | 'onOpenPrepayments' | 'onOpenYearPreview'> {
  readonly wageTaxAllowance: WageTaxAllowanceDto | null
  /** What waits for the user's confirmation; only the cockpit with figures has it. */
  readonly confirmation?: {
    readonly annexes: readonly AnnexConfirmationDto[] | null
    readonly taskCount: number
    readonly status: CockpitStatusDto
    readonly onOpen?: () => void
  }
  /** The case has prepayments: offer to enter the notice while there is none. */
  readonly invitePrepayments?: boolean
  readonly checkPaidAmount?: boolean
}

/**
 * The notices under the next step: the most important one, the others folded, so that seven of them never
 * stand between the user and the result. The Freibetrag carries a date to apply by, so it is never folded.
 */
export function CockpitNoticeStack({ year, isSignedIn, wageTaxAllowance, onOpenPrepayments, onOpenYearPreview, confirmation, invitePrepayments = false, checkPaidAmount = false }: CockpitNoticeStackProps) {
  const styles = makeStyles(useTheme())
  const { t: tr } = useTranslation(APP_NS)
  const [expanded, setExpanded] = useState(false)
  // § 37 Abs. 3 EStG and ADR-0129: both only for the running year, while something can still change.
  const running = isSignedIn && isRunningTaxYear(year)
  // A mismatch also matters when preparing a previous year's return, even if the user entered 0.
  const hint = usePrepaymentHint(year, invitePrepayments, isSignedIn && (running || checkPaidAmount) && onOpenPrepayments !== undefined)
  const showPrepayments = hint !== null && (running || hint.kind === 'mismatch')
  const showPreview = useYearPreviewHint(year, running && onOpenYearPreview !== undefined) !== null

  const notices: ReactNode[] = []
  if (confirmation && hasConfirmationNotice(confirmation.annexes, confirmation.taskCount)) {
    notices.push(
      <ConfirmationNotice key="confirmation" annexes={confirmation.annexes} taskCount={confirmation.taskCount} status={confirmation.status} {...(confirmation.onOpen ? { onOpenConfirmation: confirmation.onOpen } : {})} />,
    )
  }
  if (showPrepayments && onOpenPrepayments) notices.push(<PrepaymentHint key="prepayments" taxYear={year} invite={invitePrepayments} onOpen={onOpenPrepayments} />)
  if (showPreview && onOpenYearPreview) notices.push(<YearPreviewHint key="preview" taxYear={year} onOpen={onOpenYearPreview} />)
  const [first, ...rest] = notices

  if (notices.length === 0 && wageTaxAllowance === null) return null
  return (
    <View style={styles.noticeStack}>
      <WageTaxAllowanceNotice year={year} allowance={wageTaxAllowance} />
      {first}
      {rest.length > 0 ? (
        <Pressable accessibilityRole="button" aria-expanded={expanded} onPress={() => setExpanded((open) => !open)} style={styles.noticeToggle} testID="cockpit-weitere-hinweise">
          <DisclosureLabel open={expanded} style={styles.missingToggleText}>
            {tr('cockpit.weitereHinweise', { count: rest.length })}
          </DisclosureLabel>
        </Pressable>
      ) : null}
      {expanded ? rest : null}
    </View>
  )
}
