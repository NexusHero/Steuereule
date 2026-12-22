import { useEffect, useState } from 'react'
import { Pressable, View, Text } from 'react-native'
import { useTranslation } from 'react-i18next'
import { inkOnFunke, useBreakpoint, useTheme } from '@steuereule/ui'
import { formatEuro } from '@steuereule/core'
import type { TaxEstimateDto } from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { classifyApiFailure } from '../../net/apiFailure'
import type { TileFacts } from '../shared/tiles'
import type { MissingItem, MissingTarget } from './estimateMissing'
import { isLongHeroFigure, isLongHeroMiddle, makeStyles } from './CockpitScreen.styles'
import { dismissEffect, observeMidpoint, type Effect } from './effectMemory'
import { effectText, estimateMissingItems, missingItemText, refundText } from './cockpitFormat'
import { Calculation } from './Calculation'
import { PaymentBalance } from '../shared/PaymentBalance'
import { resultFigure, type ResultSide } from '../shared/resultFigure'
import { Bullet, DisclosureLabel } from '../shared/Glyphs'
import { Icon } from '../../icons/Icon'

interface RefundProps {
  readonly estimate: TaxEstimateDto | null
  readonly query: { isFetching: boolean; data: unknown; isError: boolean; error: unknown } | null
  readonly tileFacts?: TileFacts | null
  readonly hideRange?: boolean
  readonly partnerName: string
  /** Opens the mask that holds a missing detail; without it the details are named but lead nowhere. */
  readonly onOpenMissing?: ((target: MissingTarget) => void) | undefined
}

export function Refund({ estimate, query, tileFacts, hideRange = false, partnerName, onOpenMissing }: RefundProps) {
  const t = useTheme()
  const styles = makeStyles(t)
  const { t: tr, i18n } = useTranslation(APP_NS)

  function missingRow(item: MissingItem) {
    const target = item.target
    const person = item.person === 'B' ? tileFacts?.partner : tileFacts
    const text = missingItemText(item, tr, partnerName, person?.commute?.inputs)
    if (target === null || onOpenMissing === undefined) {
      return <Bullet key={item.raw} style={styles.refundLater} testID={`cockpit-fehlt-${item.raw}`}>{text}</Bullet>
    }
    return (
      <Pressable key={item.raw} accessibilityRole="button" accessibilityHint={tr('cockpit.erstattung.fehlt.oeffnen')} onPress={() => onOpenMissing(target)} style={styles.missingEstimateRow} testID={`cockpit-fehlt-${item.raw}`}>
        <Text style={styles.missingEstimateText}>{`${text} →`}</Text>
      </Pressable>
    )
  }

  function workExpenseNote() {
    const allowance = tileFacts?.path === 'angestellte' || tileFacts?.path === 'ch' ? tileFacts.commute?.commuterAllowance : null
    if (estimate?.kind !== 'spanne' || estimate.werbungskosten == null || allowance == null || allowance <= 0) return null
    return (
      <Text style={styles.refundLater}>
        {tr('cockpit.erstattung.arbeitsweg', { weg: formatEuro(allowance), gesamt: formatEuro(estimate.werbungskosten) })}
      </Text>
    )
  }
  return (
    <>
      {/* C-05: a failed estimate says so, not „kommt später“. A guest is not a failure: the estimate needs an account. */}
      {hideRange ? null : query?.isFetching && query.data ? (
        <Text style={styles.refundLater} accessibilityLiveRegion="polite">{tr('verlauf.aktualisierung')}</Text>
      ) : !query || (query.isError && classifyApiFailure(query.error).kind === 'account-required') ? (
        <Text style={styles.refundLater} testID="cockpit-erstattung-mit-konto">
          {tr('cockpit.erstattung.mitKonto')}
        </Text>
      ) : query.isError ? (
        <Text style={styles.refundLater} accessibilityRole="alert" testID="cockpit-erstattung-fehler">
          {tr('cockpit.erstattung.ladefehler')}
        </Text>
      ) : (
        <Text style={styles.refundLater} testID="cockpit-erstattung">{refundText(estimate, tr, i18n.language)}</Text>
      )}
      {/* A count alone leaves the user searching (Echtdatenlauf 4): each missing detail is named, with its mask. */}
      {estimateMissingItems(estimate).map(missingRow)}
      {workExpenseNote()}
      <ChurchNotices estimate={estimate} />
    </>
  )
}

export function ChurchNotices({ estimate }: { estimate: TaxEstimateDto | null }) {
  const styles = makeStyles(useTheme())
  const { t: tr } = useTranslation(APP_NS)
  return <>
      {estimate?.kind === 'spanne' && estimate.churchTaxOpen ? (
        <ChurchTaxNote
          text={
            estimate.churchTax?.kind === 'offen' && estimate.churchTax.reason
              ? tr(`cockpit.erstattung.kirchensteuerOffen.${estimate.churchTax.reason}`)
              : tr('cockpit.erstattung.kirchensteuer')
          }
        />
      ) : null}
      {estimate?.kind === 'spanne' && estimate.churchTax?.kind === 'spanne' && estimate.churchTax.capOnApplication ? (
        <Text style={styles.refundLater} testID="cockpit-kirchensteuer-kappung">{tr('cockpit.erstattung.kirchensteuerKappung')}</Text>
      ) : null}
  </>
}

/** That the church tax is not in the estimate yet is one short line; why, and what to do, folds out on a tap. */
function ChurchTaxNote({ text }: { readonly text: string }) {
  const t = useTheme()
  const styles = makeStyles(t)
  const { t: tr } = useTranslation(APP_NS)
  const [open, setOpen] = useState(false)
  return (
    <>
      <Pressable accessibilityRole="button" aria-expanded={open} onPress={() => setOpen((v) => !v)} style={styles.churchNote} testID="cockpit-kirchensteuer-hinweis">
        <Icon name="info" size={16} />
        <DisclosureLabel open={open} style={styles.churchNoteLabel}>{tr('cockpit.erstattung.kirchensteuerKurz')}</DisclosureLabel>
      </Pressable>
      {open ? <Text style={styles.refundLater} testID="cockpit-kirchensteuer-offen">{text}</Text> : null}
    </>
  )
}

const HERO_LABEL = {
  even: 'cockpit.hero.ergebnisLabel',
  refund: 'cockpit.hero.erstattungLabel',
  backPayment: 'cockpit.hero.nachzahlungLabel',
  either: 'cockpit.hero.ergebnisLabel',
} as const satisfies Record<ResultSide, string>

/**
 * The refund or back payment as the hero's headline (UX review H1), with the effect of the last change
 * underneath: what moved, in which area and form, and by how much.
 */
export function RefundHeadline({ year, estimate, joined = false, compact = false }: { compact?: boolean; joined?: boolean; readonly year: number; readonly estimate: TaxEstimateDto | null }) {
  const t = useTheme()
  const bp = useBreakpoint()
  const styles = makeStyles(t, bp)
  const { t: tr } = useTranslation(APP_NS)
  const result = estimate?.kind === 'spanne' ? (estimate.result ?? null) : null
  const midpoint = result === null ? null : Math.round((result.from + result.to) / 2)
  const [expanded, setExpanded] = useState(false)
  const [effect, setEffect] = useState<Effect | null>(null)
  useEffect(() => {
    setEffect(observeMidpoint(year, midpoint))
  }, [year, midpoint])
  if (result === null) return null
  const { side, value } = resultFigure(result, tr)
  // Exactly 0 € (e.g. a pension below the basic allowance) is neither a refund nor a back payment.
  const even = side === 'even'
  const label = HERO_LABEL[side]
  const refund = result.from > 0
  const debt = result.to < 0
  const color = refund ? inkOnFunke(t) : debt && t.mode === 'light' ? t.color.grund : t.color.tinte
  const surface = refund ? t.color.funke : debt ? t.color.nacht : t.color.karte
  const figure = { color, fontVariant: ['tabular-nums'] as ['tabular-nums'] }
  // A range on one side of zero has a middle worth one glance: the big figure, marked as approximate,
  // with the range itself right under it. A range from back payment to refund has no such middle.
  const oneSided = result.from !== result.to && (side === 'refund' || side === 'backPayment')
  const middle = oneSided && midpoint !== null ? tr('cockpit.hero.mitte', { betrag: formatEuro(Math.abs(midpoint)) }) : null
  function renderFigure() {
    return (
      <View style={[{ backgroundColor: surface, borderRadius: t.radius.lg, padding: bp === 's' ? t.space.s4 : t.space.s5 }, joined && styles.joinedResult]}>
        <View testID="cockpit-erstattung" style={{ gap: t.space.s1 }}>
          <Text style={[compact ? t.type.small : t.type.bodyStrong, figure]}>{tr(label)}</Text>
          {side === 'either' ? <Text style={[compact ? t.type.bodyStrong : t.type.headline, figure]}>{tr('cockpit.reading.either')}</Text> : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.s2, justifyContent: 'space-between', alignItems: 'center' }}>
            {middle !== null ? <Text style={[compact ? t.type.headline : isLongHeroMiddle(middle, bp) ? styles.heroValueLong : styles.heroValue, figure, !compact && { width: '100%' }]} testID="cockpit-erstattung-mitte">{middle}</Text> : null}
            <Text style={[middle !== null || side === 'either' || compact ? t.type.bodyStrong : isLongHeroFigure(value) ? styles.heroValueLong : styles.heroValue, figure]} testID="cockpit-erstattung-betrag">{value}</Text>
            <Pressable accessibilityRole="button" aria-expanded={expanded} onPress={() => setExpanded(!expanded)} style={{ minHeight: 44, justifyContent: 'center', alignItems: 'center', paddingHorizontal: t.space.s3, borderRadius: t.radius.pille, backgroundColor: color + '10' }}>
              <Text style={[t.type.labelStrong, figure]}>{tr('cockpit.reading.math')}</Text>
            </Pressable>
          </View>
          {even ? <Text style={[styles.effectLine, figure]} testID="cockpit-ausgeglichen">{tr('cockpit.hero.ausgeglichen')}</Text> : null}
        </View>
      </View>
    )
  }

  return (
    // One element reads as the whole statement („Voraussichtliche Erstattung ca. 514 € 483–544 €“) for screen readers and checks.
    <>
      {renderFigure()}
      {expanded && estimate ? <Calculation estimate={estimate} /> : null}
      {compact && <ChurchNotices estimate={estimate} />}
      <PaymentBalance estimate={estimate} />
      {estimate?.churchTax?.kind === 'none' ? <Text style={styles.effectLine}>{tr('strom.fertig.keineKirchensteuer')}</Text> : null}
      {/* Outside the statement above: its euro amount is the change, not the estimate. */}
      {effect?.deltaEur === 0 ? <Text style={styles.effectLine}>{tr('cockpit.wirkung.unveraendert')}</Text> : null}
      {effect !== null && effect.deltaEur !== 0 ? (
        <Pressable accessibilityRole="button" accessibilityHint={tr('cockpit.wirkung.schliessen')} onPress={() => { dismissEffect(year); setEffect(null) }} testID="cockpit-wirkung">
          <Text style={styles.effectLine}>{effectText(effect, tr)}</Text>
        </Pressable>
      ) : null}
    </>
  )
}
