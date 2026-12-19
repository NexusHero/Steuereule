import { useTranslation } from 'react-i18next'
import { Pressable, Text } from 'react-native'
import { useTheme } from '@steuereule/ui'
import { labelInName } from '../shared/labelInName'
import { Icon, type IconName } from '../../icons/Icon'
import { APP_NS } from '../../i18n/resources'
import { CockpitTiles } from './CockpitTiles'
import type { TileFacts } from '../shared/tiles'
import type { MissingItem } from './estimateMissing'
import { CockpitInbox } from './CockpitInbox'
import { makeStyles } from './CockpitScreen.styles'
import { EvenGrid } from '../shared/EvenGrid'
import type { CockpitEmptyProps } from './cockpitTypes'

/** The quieter actions below the tiles; shared by the empty and the loaded Cockpit. */
export function SecondaryActions({
  tileFacts,
  onOpenAssessment,
  onOpenOfficialForm,
  onOpenCapital,
  onOpenRental,
  onOpenKinder,
  onOpenPrintout,
  kinderTestID,
}: {
  readonly tileFacts: TileFacts | null
  readonly onOpenAssessment: () => void
  readonly onOpenOfficialForm?: (() => void) | undefined
  readonly onOpenCapital: () => void
  readonly onOpenRental: () => void
  readonly onOpenKinder?: (() => void) | undefined
  readonly onOpenPrintout?: (() => void) | undefined
  readonly kinderTestID: string
}) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const styles = makeStyles(t)
  // A symbol with one word below it; the full name stays for whoever does not see the symbol.
  const action = (label: string, short: string, onPress: () => void, testID: string, icon: IconName) => (
    <Pressable key={testID} accessibilityRole="button" aria-label={labelInName(label, short)} onPress={onPress} testID={testID} style={styles.secondaryGridItem}>
      <Icon name={icon} size={24} />
      <Text style={styles.secondaryGridLabel}>{short}</Text>
    </Pressable>
  )
  // Once tiles show, Kapital, Vermietung and Kinder are tiles or under „Weitere Themen“: only without
  // tiles (no interview answers yet) do they need a way in here.
  const withoutTiles = tileFacts === null
  return (
    <EvenGrid columns={{ s: 3, m: 3, l: 3 }} style={styles.secondaryGrid}>
      {action(tr('cockpit.checkBescheid'), tr('cockpit.kurz.bescheid'), onOpenAssessment, 'cockpit-bescheid', 'assessment')}
      {onOpenOfficialForm ? action(tr('cockpit.amtlichesFormular'), tr('cockpit.kurz.formular'), onOpenOfficialForm, 'cockpit-formular', 'form') : null}
      {withoutTiles ? action(tr('cockpit.checkKapital'), tr('cockpit.kurz.kapital'), onOpenCapital, 'cockpit-kapital', 'coins') : null}
      {withoutTiles ? action(tr('cockpit.checkVermietung'), tr('cockpit.kurz.vermietung'), onOpenRental, 'cockpit-vermietung', 'house') : null}
      {withoutTiles && onOpenKinder ? action(tr('cockpit.checkKinder'), tr('cockpit.kurz.kinder'), onOpenKinder, kinderTestID, 'child') : null}
      {onOpenPrintout ? action(tr('ausdruck.cockpitCta'), tr('cockpit.kurz.ausdruck'), onOpenPrintout, 'cockpit-ausdruck', 'printer') : null}
    </EvenGrid>
  )
}

interface CockpitWorkAreaProps
  extends Pick<
    CockpitEmptyProps,
    'year' | 'tileFacts' | 'isSignedIn' | 'isJointMarried' | 'partnerName' | 'findings' | 'onOpenTile' | 'onOpenPartner' | 'onOpenSubmission' | 'onOpenReceipts'
  > {
  readonly alreadyFiled?: boolean
  readonly hasPositiveRefund?: boolean
  /** What the estimate still lacks: the tile that holds it does not read „Erledigt“. */
  readonly estimateMissing?: readonly MissingItem[]
}

/** Inbox and tiles — the same on the empty and the loaded Cockpit. */
export function CockpitWorkArea({ alreadyFiled = false, year, tileFacts, isSignedIn, isJointMarried, partnerName, findings, onOpenTile, onOpenPartner, onOpenSubmission, onOpenReceipts, hasPositiveRefund = false, estimateMissing }: CockpitWorkAreaProps) {
  return (
    <>
      {isSignedIn && onOpenReceipts ? <CockpitInbox onOpenReceipts={onOpenReceipts} /> : null}
      {tileFacts !== null ? (
        <CockpitTiles
          facts={tileFacts}
          year={year}
          isSignedIn={isSignedIn}
          isJointMarried={isJointMarried}
          partnerName={partnerName}
          conflicts={findings.conflicts}
          notices={findings.notices}
          hasPositiveRefund={hasPositiveRefund}
          {...(estimateMissing ? { estimateMissing } : {})}
          onOpenTile={onOpenTile}
          {...(onOpenPartner ? { onOpenPartner } : {})}
          alreadyFiled={alreadyFiled}
          {...(onOpenSubmission ? { onOpenSubmission } : {})}
        />
      ) : null}
    </>
  )
}
