import { useEffect, useRef } from 'react'
import { useMoreTopicsExpanded } from './moreTopics'
import { Pressable, Text, View, type TextStyle, type ViewStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, Card, hapticSuccess, useBreakpoint, useTheme, type UiTheme } from '@steuereule/ui'
import { useQueryClient } from '@tanstack/react-query'
import { GERMAN_JOB_TOO, hasWageJob, partnerDeclaresBusiness, type Answers, type Conflict, type Notice } from '@steuereule/core'
import {
  useBusinessControllerProfile,
  useCapitalControllerGet,
  useChSalaryCertificateControllerGet,
  useChildrenControllerList,
  useCommuteControllerGet,
  useLinkControllerGet,
  useLstbControllerGetLstb,
  usePensionControllerGet,
  useRentalControllerGet,
  type MasterDataResponseDto,
} from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import type { PartnerAreaParam } from '../../navigation/routes'
import type { FunnelPath } from '../funnel/KontoWandScreen'
import { CockpitPartnerSection } from './CockpitPartnerSection'
import { derivePersonas } from '../shared/personas'
import { declaresSelfEmployment, useSelfEmploymentCapability } from '../../config/useSelfEmployment'
import { tileStyles } from './tileStyles'
import { partnerAreasWithMissing, tilesWithMissing, type MissingItem } from './estimateMissing'
import { TILES, groupTiles, hasAnswersForEntry, isRequiredTile, isSettled, tileHintSeverity, type PartnerFacts, type TileDefinition, type TileFacts, type TileId, type TileStatus } from '../shared/tiles'
import { DisclosureLabel } from '../shared/Glyphs'
import { EvenGrid } from '../shared/EvenGrid'
import { StatusMark, TILE_COLUMNS } from './CockpitStatusMark'

export function useCockpitTileFacts(
  year: number,
  enabled: boolean,
  path: FunnelPath | null,
  answers: Answers,
  masterData?: MasterDataResponseDto | null,
): TileFacts | null {
  const active = enabled && path !== null
  // A cross-border commuter may have had a German job earlier in the year (ADR-0079): the Strom asks for that certificate too.
  const lstb = useLstbControllerGetLstb(year, undefined, { query: { enabled: active && (path === 'angestellte' || path === 'ch') } })
  const ch = useChSalaryCertificateControllerGet(year, undefined, { query: { enabled: active && path === 'ch' } })
  const pension = usePensionControllerGet(year, undefined, { query: { enabled: active && path === 'rente' } })
  const commute = useCommuteControllerGet(year, undefined, { query: { enabled: active && path !== 'rente' } })
  const capital = useCapitalControllerGet(year, { query: { enabled: active } })
  const rental = useRentalControllerGet(year, { query: { enabled: active } })
  const hasChildren = answers.kinder !== undefined && answers.kinder !== 'Nein'
  const children = useChildrenControllerList(year, { query: { enabled: active && hasChildren } })
  const partner = usePartnerFacts(year, active && answers.familienstand === 'Verheiratet', answers)
  // The self-employment tile exists only with the server's switch on and a declared self-employment.
  const capability = useSelfEmploymentCapability()
  const selfEmployment = capability.enabled && declaresSelfEmployment(answers)
  const partnerBusiness = capability.enabled && partner?.joint === true && partnerDeclaresBusiness(answers)
  const bookB = useBusinessControllerProfile(year, { person: 'B' }, { query: { enabled: active && partnerBusiness, retry: false } })
  const business = useBusinessControllerProfile(year, undefined, { query: { enabled: active && selfEmployment, retry: false } })

  if (!active || path === null) return null

  // Tiles whose query is still loading or failed: their status is unknown, so none is shown (honest states).
  // A failed one is also named as failed (WEB-45, NC-06): never „offen“, never the next step.
  const pendingTiles = new Set<TileId>()
  const failedTiles = new Set<TileId>()
  const track = (id: TileId, relevant: boolean, query: { isPending: boolean; isError: boolean }) => {
    if (!relevant) return
    if (query.isError) failedTiles.add(id)
    if (query.isPending || query.isError) pendingTiles.add(id)
  }
  track('lstb', path === 'angestellte' || path === 'ch', lstb)
  track('ch', path === 'ch', ch)
  track('rente', path === 'rente', pension)
  track('arbeitsweg', path !== 'rente', commute)
  track('kapital', true, capital)
  track('vermietung', true, rental)
  track('kinder', hasChildren, children)
  track('selbststaendig', selfEmployment, business)
  track('selbststaendig', partnerBusiness, bookB)

  function activeValues() {
    return {
      lstb: path === 'angestellte' || path === 'ch' ? queryValue(lstb) : null,
      ch: path === 'ch' ? queryValue(ch) : null,
      pension: path === 'rente' ? queryValue(pension) : null,
      commute: path !== 'rente' ? queryValue(commute) : null,
      children: hasChildren ? queryValue(children) : null,
    }
  }
  return {
    path,
    answers,
    masterData: masterData ?? null,
    ...(pendingTiles.size > 0 ? { pendingTiles } : {}),
    ...(failedTiles.size > 0 ? { failedTiles } : {}),
    ...activeValues(),
    capital: queryValue(capital),
    rental: queryValue(rental),
    partner,
    ...(selfEmployment ? { selfEmployment: true, business: business.data?.data ?? null } : {}),
    ...(partnerBusiness ? { partnerBusiness: bookB.data?.data ?? null } : {}),
  }
}

/**
 * Person B of a joint return recorded in this account, and what is entered for B — loaded only for the
 * masks the basis says B has (ADR-0088). Undefined for a single user; null when B files separately or
 * has an account of their own.
 */
function usePartnerFacts(year: number, married: boolean, answers: Answers): PartnerFacts | null | undefined {
  const link = useLinkControllerGet(year, { query: { enabled: married } })
  const linkData = link.data?.data ?? null
  const joint = linkData !== null && linkData.filingType === 'zusammen' && !linkData.personBHasOwnAccount
  const job = answers['partner-job']
  const employed = married && joint && hasWageJob(job)
  const swiss = employed && answers['partner-ausland'] === 'Ja, in die Schweiz'
  const B = { person: 'B' } as const
  const lstb = useLstbControllerGetLstb(year, B, { query: { enabled: employed } })
  const commute = useCommuteControllerGet(year, B, { query: { enabled: employed } })
  const ch = useChSalaryCertificateControllerGet(year, B, { query: { enabled: swiss } })
  const pension = usePensionControllerGet(year, B, { query: { enabled: married && joint && job === 'Rente' } })
  if (!married) return undefined
  if (link.isPending || link.isError) return { joint: false, name: null, birthDate: null, pending: true, ...(link.isError ? { failed: true } : {}) }
  if (!joint) return null
  const activeQueries = [
    ...(employed ? [lstb, commute] : []),
    ...(swiss ? [ch] : []),
    ...(married && job === 'Rente' ? [pension] : []),
  ]
  const pending = activeQueries.some((q) => q.isPending || q.isError)
  const failedB = activeQueries.some((q) => q.isError)
  return {
    joint: true,
    name: linkData.personB?.firstName ?? null,
    birthDate: linkData.personB?.geburtsdatum ?? null,
    ...(pending ? { pending: true } : {}),
    ...(failedB ? { failed: true } : {}),
    lstb: employed ? queryValue(lstb) : null,
    commute: employed ? queryValue(commute) : null,
    ch: swiss ? queryValue(ch) : null,
    pension: job === 'Rente' ? queryValue(pension) : null,
  }
}

/** Some areas could not be read: said once above the tiles, with a retry of exactly the failed reads. */
function FailedAreasNotice() {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const queryClient = useQueryClient()
  return (
    <View accessibilityRole="alert" style={{ marginBottom: t.space.s3, gap: t.space.s2 }} testID="cockpit-bereiche-fehler">
      <Text style={{ ...t.type.body, color: t.color.fehler }}>{tr('cockpit.bereicheFehler')}</Text>
      <Button variant="ghost" onPress={() => void queryClient.refetchQueries({ type: 'active', predicate: (q) => q.state.status === 'error' })} testID="cockpit-bereiche-erneut">
        {tr('apiFehler.retry')}
      </Button>
    </View>
  )
}

export function tileRevisitFlag(tile: TileDefinition, answers: Answers): boolean {
  return tile.route.screen === 'Catalog' && hasAnswersForEntry(tile.route.entry, answers)
}

export interface CockpitTilesProps {
  readonly facts: TileFacts
  readonly year?: number
  readonly isSignedIn?: boolean
  readonly isJointMarried?: boolean
  readonly partnerName?: string
  readonly conflicts?: readonly Conflict[]
  readonly notices?: readonly Notice[]
  readonly hasPositiveRefund?: boolean
  /** What the estimate still lacks: the tile that holds it reads „Offen“; the hero names the detail. */
  readonly estimateMissing?: readonly MissingItem[]
  readonly onOpenTile: (tile: TileDefinition, revisit: boolean) => void
  readonly alreadyFiled?: boolean
  readonly onOpenSubmission?: () => void
  readonly onOpenPartner?: (area: PartnerAreaParam, name: string) => void
}


export function CockpitTiles({
  facts,
  year,
  isSignedIn = false,
  isJointMarried = false,
  partnerName,
  conflicts = [],
  notices = [],
  hasPositiveRefund = false,
  estimateMissing = [],
  onOpenTile,
  onOpenSubmission,
  alreadyFiled = false,
  onOpenPartner,
}: CockpitTilesProps) {
  const bp = useBreakpoint()
  const t = useTheme()
  const styles = makeStyles(t)
  const { t: tr } = useTranslation(APP_NS)
  const [moreExpanded, setMoreExpanded] = useMoreTopicsExpanded()
  const prevStatusesRef = useRef<{ year: number | undefined; map: Map<TileId, TileStatus> }>({
    year,
    map: new Map(),
  })

  useEffect(() => {
    if (prevStatusesRef.current.year !== year) {
      prevStatusesRef.current = { year, map: new Map() }
    }
    const prev = prevStatusesRef.current.map
    let newlyCompleted = false
    for (const tile of TILES) {
      if (!tile.isVisible(facts)) continue
      if (facts.pendingTiles?.has(tile.id)) continue
      const nextStatus = tile.status(facts)
      const previousStatus = prev.get(tile.id)
      if (previousStatus !== undefined && previousStatus !== 'erledigt' && nextStatus === 'erledigt') {
        newlyCompleted = true
      }
      prev.set(tile.id, nextStatus)
    }
    if (newlyCompleted) {
      void hapticSuccess()
    }
  }, [facts, year])

  const personas = derivePersonas(facts.answers, facts.masterData)
  // UX review 2026-11: tiles are grouped by what is left to do, so progress shows at a glance.
  const missingByTile = tilesWithMissing(estimateMissing)
  const { required, optional, done, more } = groupTiles(facts, (id) => tileHintSeverity(id, conflicts, notices) !== null || missingByTile.has(id))
  /** A tile is not done while the estimate lacks something it holds (Echtdatenlauf 4). */
  const statusOf = (tile: TileDefinition): TileStatus => {
    const status = tile.status(facts)
    return status === 'erledigt' && missingByTile.has(tile.id) ? 'offen' : status
  }
  const boosterTitleKey = () =>
    personas.has('grenzgaenger') && !hasPositiveRefund
      ? 'cockpit.boosterUeberschrift.nachzahlung'
      : 'cockpit.boosterUeberschrift.erstattung'

  /** The status pill of a tile, the same on a card and on a row; none while the tile's data is still loading. */
  function renderBadge(tile: TileDefinition, status: TileStatus, isOptional: boolean, quiet = false) {
    if (facts.failedTiles?.has(tile.id)) {
      return (
        <View style={statusPillStyle('offen', styles)} testID={`cockpit-kachel-${tile.id}-badge`}>
          <Text style={styles.hintBlocker} testID={`cockpit-kachel-${tile.id}-fehler`}>
            {tr('cockpit.kachel.status.fehler')}
          </Text>
        </View>
      )
    }
    if (facts.pendingTiles?.has(tile.id)) return null
    // The heading above already says „optional“; the pill would repeat it in every row.
    if (isOptional) return null
    // Under „Erledigt“ the check is enough; its name stays for whoever does not see it.
    if (quiet && status === 'erledigt') {
      return (
        <View accessible accessibilityRole="image" accessibilityLabel={statusLabel(status, tr)} testID={`cockpit-kachel-${tile.id}-status`}>
          <StatusMark status={status} color={styles.statusDone.color} />
        </View>
      )
    }
    // „Offen“ is what a tile is until it is done: its mark is enough, its name stays for whoever does not see it.
    if (status === 'offen') {
      return (
        <View accessible accessibilityRole="image" accessibilityLabel={statusLabel(status, tr)} style={styles.statusDotOpen} testID={`cockpit-kachel-${tile.id}-status`}>
          <StatusMark status={status} color={styles.statusOpen.color} />
        </View>
      )
    }
    return (
      <View style={statusPillStyle(status, styles)} testID={`cockpit-kachel-${tile.id}-badge`}>
        <StatusMark status={status} color={statusGlyphStyle(status, styles).color} />
        <Text style={statusStyle(status, styles)} testID={`cockpit-kachel-${tile.id}-status`}>
          {statusLabel(status, tr)}
        </Text>
      </View>
    )
  }

  function renderTile(tile: TileDefinition) {
    const status = statusOf(tile)
    const revisit = tileRevisitFlag(tile, facts.answers)
    const severity = tileHintSeverity(tile.id, conflicts, notices)
    const isCompactDone = isSettled(status) && severity === null
    // An open tile that never blocks the return says so instead of reading like a duty.
    const isOptional = status === 'offen' && !isRequiredTile(tile, facts.path, facts) && !missingByTile.has(tile.id)
    return (
      <Pressable
        key={tile.id}
        accessibilityRole="button"
        onPress={() => onOpenTile(tile, revisit)}
        style={bp === 's' ? styles.tileWrapNarrow : styles.tileWrapWide}
        testID={`cockpit-kachel-${tile.id}`}
      >
        <Card variant="default" style={[styles.card, isCompactDone ? styles.cardDone : styles.cardActive]}>
          <View style={styles.tileHeaderRow}>
            <Text style={[styles.title, isCompactDone ? styles.titleDone : null]}>{tr(tile.titleKey)}</Text>
            {renderBadge(tile, status, isOptional)}
          </View>
          {severity !== null ? (
            <Text
              style={severity === 'blocker' ? styles.hintBlocker : styles.hintWarning}
              testID={`cockpit-kachel-${tile.id}-hinweis`}
            >
              {tr(severity === 'blocker' ? 'cockpit.kachel.hinweis.blocker' : 'cockpit.kachel.hinweis.warnung')}
            </Text>
          ) : null}
        </Card>
      </Pressable>
    )
  }

  /**
   * The same tile as one line of a list (UX review 2026-11): what is optional or done needs no card of
   * its own, so the open duties stand out and the screen gets shorter. Same test ids as the card.
   */
  function renderRow(tile: TileDefinition, index: number) {
    const status = statusOf(tile)
    const revisit = tileRevisitFlag(tile, facts.answers)
    const severity = tileHintSeverity(tile.id, conflicts, notices)
    const isOptional = status === 'offen' && !isRequiredTile(tile, facts.path, facts) && !missingByTile.has(tile.id)
    return (
      <Pressable
        key={tile.id}
        accessibilityRole="button"
        onPress={() => onOpenTile(tile, revisit)}
        style={[styles.row, index > 0 ? styles.rowDivider : null]}
        testID={`cockpit-kachel-${tile.id}`}
      >
        <View style={styles.rowCopy}>
          <Text style={styles.rowTitle} numberOfLines={2}>
            {tr(tile.titleKey)}
          </Text>
          {severity !== null ? (
            <Text style={severity === 'blocker' ? styles.hintBlocker : styles.hintWarning} testID={`cockpit-kachel-${tile.id}-hinweis`}>
              {tr(severity === 'blocker' ? 'cockpit.kachel.hinweis.blocker' : 'cockpit.kachel.hinweis.warnung')}
            </Text>
          ) : null}
        </View>
        {renderBadge(tile, status, isOptional, isSettled(status) && severity === null)}
      </Pressable>
    )
  }

  const anyFailed = (facts.failedTiles?.size ?? 0) > 0 || facts.partner?.failed === true
  return (
    <View style={styles.section} testID="cockpit-kacheln">
      {anyFailed ? <FailedAreasNotice /> : null}
      {isJointMarried ? (
        <Text style={styles.sectionHeading} testID="cockpit-bereich-du">
          {tr('cockpit.bereich.du')}
        </Text>
      ) : null}
      {required.length > 0 ? (
        <>
          <View style={styles.groupHeadingRow}>
            <Text style={styles.boosterHeading} testID="cockpit-bereich-pflicht">
              {tr('cockpit.gruppe.pflicht')}
            </Text>
          </View>
          <EvenGrid columns={TILE_COLUMNS}>{required.map((tile) => renderTile(tile))}</EvenGrid>
        </>
      ) : null}
      {optional.length > 0 || more.length > 0 ? (
        <View style={styles.groupHeadingRow}>
          <Text style={styles.boosterHeading} testID="cockpit-booster-ueberschrift">
            {tr(boosterTitleKey())}
          </Text>
          {optional.length > 0 ? <Text style={styles.groupNote}>{tr('cockpit.gruppe.optional')}</Text> : null}
        </View>
      ) : null}
      {optional.length > 0 ? <View style={styles.rowList}>{optional.map((tile, index) => renderRow(tile, index))}</View> : null}
      {more.length > 0 ? (
        <View style={styles.moreBlock}>
          <Pressable
            accessibilityRole="button"
            aria-expanded={moreExpanded}
            onPress={() => setMoreExpanded((v) => !v)}
            style={styles.moreToggle}
            testID="cockpit-weitere-themen"
          >
            <DisclosureLabel open={moreExpanded} style={styles.moreToggleText}>{tr('cockpit.weitereThemen')}</DisclosureLabel>
          </Pressable>
          {moreExpanded ? <View style={styles.rowList}>{more.map((tile, index) => renderRow(tile, index))}</View> : null}
        </View>
      ) : null}
      {done.length > 0 ? (
        <>
          <View style={styles.groupHeadingRow}>
            <Text style={styles.boosterHeading} testID="cockpit-bereich-erledigt">
              {tr('cockpit.gruppe.erledigt')}
            </Text>
          </View>
          <View style={styles.rowList}>{done.map((tile, index) => renderRow(tile, index))}</View>
        </>
      ) : null}
      {isJointMarried && year !== undefined && onOpenPartner ? (
        <CockpitPartnerSection
          year={year}
          partnerName={partnerName ?? tr('cockpit.bereich.partnerFallback')}
          enabled={isSignedIn}
          crossBorder={facts.answers['partner-ausland'] === 'Ja, in die Schweiz' || (facts.answers['partner-ausland'] === undefined && facts.answers.ausland === 'Ja, in die Schweiz')}
          partnerJob={facts.answers['partner-job']}
          partnerGermanJob={facts.answers['partner-de-job'] === GERMAN_JOB_TOO}
          openAreas={new Set(partnerAreasWithMissing(estimateMissing).keys())}
          onOpenPartner={onOpenPartner}
        />
      ) : null}
      {!alreadyFiled ? (
        <Pressable
          accessibilityRole="button"
          onPress={onOpenSubmission}
          style={styles.submissionWrap}
          testID="cockpit-abgabe-vorbereiten"
        >
          <Card variant="default" style={styles.card}>
            <Text style={styles.submissionTitle}>{tr('cockpit.abgabe.titel')}</Text>
          </Card>
        </Pressable>
      ) : null}
    </View>
  )
}

function statusLabel(status: TileStatus, tr: ReturnType<typeof useTranslation<typeof APP_NS>>['t']): string {
  if (status === 'erledigt') return tr('cockpit.kachel.status.erledigt')
  if (status === 'kein-thema') return tr('cockpit.kachel.status.keinThema')
  if (status === 'betrag-offen') return tr('cockpit.kachel.status.betragOffen')
  return tr('cockpit.kachel.status.offen')
}

/** The tile's state as a line icon beside its word; „kein Thema“ has none, the word says it. */
function statusPillStyle(status: TileStatus, styles: ReturnType<typeof makeStyles>): ViewStyle {
  if (status === 'erledigt') return styles.statusPillDone
  if (status === 'kein-thema') return styles.statusPillOptional
  if (status === 'betrag-offen') return styles.statusPillLater
  return styles.statusPillOpen
}

function statusGlyphStyle(status: TileStatus, styles: ReturnType<typeof makeStyles>): TextStyle {
  if (status === 'erledigt') return styles.statusDone
  if (status === 'kein-thema') return styles.statusOptional
  if (status === 'betrag-offen') return styles.statusLater
  return styles.statusOpen
}

function statusStyle(status: TileStatus, styles: ReturnType<typeof makeStyles>): TextStyle {
  if (status === 'erledigt') return styles.statusDone
  if (status === 'kein-thema') return styles.statusOptional
  if (status === 'betrag-offen') return styles.statusLater
  return styles.statusOpen
}

function makeStyles(t: UiTheme) {
  const tile = tileStyles(t)
  const { statusPillBase, statusBase } = tile
  const section: ViewStyle = {
    width: '100%',
    marginTop: t.space.s4,
    gap: t.space.s3,
  }
  // Set apart from the list above: directly under „Erledigt“ it would read as one more finished area.
  const submissionWrap: ViewStyle = { width: '100%', marginTop: t.space.s5 }
  const submissionTitle: TextStyle = {
    ...t.type.cardTitle,
    color: t.color.tinte,
  }
  const statusPillLater: ViewStyle = { ...statusPillBase, backgroundColor: t.color.warnWeich }
  const statusPillOptional: ViewStyle = { ...statusPillBase, borderWidth: 1, borderColor: t.color.linieWeich }
  const statusLater: TextStyle = { ...statusBase, color: t.color.warn }
  const statusOptional: TextStyle = { ...statusBase, color: t.color.tinte2 }
  const groupHeadingRow: ViewStyle = { marginTop: t.space.s3, flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: t.space.s2 }
  const rowList: ViewStyle = {
    width: '100%',
    borderWidth: t.space.kontur,
    borderColor: t.color.linieWeich,
    borderRadius: t.radius.m,
    backgroundColor: t.color.karte,
    overflow: 'hidden',
  }
  // 48 px keeps the row a comfortable touch target (WCAG 2.5.8).
  const row: ViewStyle = {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.space.s2,
    minHeight: 48,
    paddingVertical: t.space.s2,
    paddingHorizontal: t.space.s4,
  }
  const rowDivider: ViewStyle = { borderTopWidth: 1, borderTopColor: t.color.linieWeich }
  const rowCopy: ViewStyle = { flex: 1, minWidth: 0 }
  // The text face, not the display face: a title like „Haushalt & Handwerker“ fits the line at 375 px.
  const rowTitle: TextStyle = { ...t.type.bodyStrong, color: t.color.tinte }
  const groupNote: TextStyle = { ...t.type.meta, color: t.color.tinte2 }
  const hintBase: TextStyle = {
    ...t.type.label,
    marginTop: t.space.s1,
  }
  const hintBlocker: TextStyle = { ...hintBase, color: t.color.fehler }
  const hintWarning: TextStyle = { ...hintBase, color: t.color.warn }
  const boosterHeading: TextStyle = {
    ...t.type.subhead,
    color: t.color.tinte,
  }
  const sectionHeading: TextStyle = {
    ...t.type.itemTitle,
    color: t.color.tinte2,
  }
  const moreBlock: ViewStyle = { width: '100%', gap: t.space.s2 }
  const moreToggle: ViewStyle = { alignSelf: 'flex-start', paddingVertical: t.space.s1 }
  const moreToggleText: TextStyle = {
    ...t.type.label,
    color: t.color.tinte2,
  }

  return {
    ...tile,
    section,
    submissionWrap,
    submissionTitle,
    statusPillLater,
    statusPillOptional,
    statusOptional,
    groupHeadingRow,
    groupNote,
    rowList,
    row,
    rowDivider,
    rowCopy,
    rowTitle,
    statusLater,
    hintBlocker,
    hintWarning,
    boosterHeading,
    sectionHeading,
    moreBlock,
    moreToggle,
    moreToggleText,
  }
}

function queryValue<T>(query: { readonly data?: { readonly data: T } | undefined }): T | null {
  return query.data?.data ?? null
}
