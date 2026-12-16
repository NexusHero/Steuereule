import { type ComponentRef, useEffect, useRef, useState } from 'react'
import { ConnectionChip, type ConnectionView } from './chat/ConnectionStatus'
import { Platform, Pressable, Text, View, type TextStyle, type ViewStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useTheme, type UiTheme } from '@steuereule/ui'
import { APP_NS } from '../../i18n/resources'
import { OwlMark } from '../../marks/OwlMark'
import { StrokeIcon, type StrokeIconName } from '../../icons/StrokeIcon'
import { BackButton } from '../shared/BackButton'

export interface OwlTopBarProps {
  readonly onBack?: (() => void) | undefined
  /** Open hints of the owl (its proactive cards). */
  readonly hintCount: number
  /** Proposals waiting to be applied. */
  readonly draftCount: number
  readonly panelOpen: boolean
  readonly onTogglePanel: () => void
  readonly onOpenPrivacy: () => void
  /** Without it there is nothing to configure here (e.g. the local preview). */
  readonly onOpenSettings?: (() => void) | undefined
  /** Shows or hides the conversations: the sidebar on a wide screen, the drawer elsewhere; absent where there is no list. */
  readonly onOpenConversations?: (() => void) | undefined
  /** Whether the list it opens is showing right now (sidebar or drawer). */
  readonly conversationsExpanded?: boolean | undefined
  /** The status of the connection (#488): a dot and a word, tapped for details. */
  readonly connection?: ConnectionView | undefined
  readonly onOpenConnection?: (() => void) | undefined
  /** Opens the human-readable session summary sheet. */
  readonly onOpenSessionSummary?: (() => void) | undefined
  /** Phone width: the connection shows as a dot only. */
  readonly compact?: boolean | undefined
}

/**
 * The one slim line above the chat (#476, chat-first). Left the way to the conversations and the
 * name; right the connection and three quiet icons: privacy, the owl's hints and drafts (with a
 * count when something waits) and its settings. Nothing here may outshine the conversation.
 */
export function OwlTopBar({
  onBack,
  hintCount,
  draftCount,
  panelOpen,
  onTogglePanel,
  onOpenPrivacy,
  onOpenSettings,
  onOpenConversations,
  conversationsExpanded = false,
  connection,
  onOpenConnection,
  onOpenSessionSummary,
  compact = false,
}: OwlTopBarProps) {
  const t = useTheme()
  const styles = makeStyles(t)
  const { t: tr } = useTranslation(APP_NS)
  const hints = hintCount > 0 ? tr('eule.workspace.topbar.hints', { count: hintCount }) : null
  const drafts = draftCount > 0 ? tr('eule.workspace.topbar.drafts', { count: draftCount }) : null
  const waiting = [hints, drafts].filter((part): part is string => part !== null).join(' · ') || tr('eule.workspace.topbar.hintsNone')
  const count = hintCount + draftCount

  const [menuOpen, setMenuOpen] = useState(false)
  const moreButton = useRef<ComponentRef<typeof Pressable>>(null)
  useEffect(() => {
    if (!menuOpen || Platform.OS !== 'web' || typeof window === 'undefined') return
    const dismiss = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented) return
      event.preventDefault()
      event.stopPropagation()
      setMenuOpen(false)
      moreButton.current?.focus()
    }
    window.addEventListener('keydown', dismiss, true)
    return () => window.removeEventListener('keydown', dismiss, true)
  }, [menuOpen])

  const choose = (action: () => void) => () => {
    setMenuOpen(false)
    action()
  }

  const iconButton = (icon: StrokeIconName, label: string, onPress: () => void, testID: string, extra?: { readonly expanded?: boolean; readonly badge?: number; readonly buttonRef?: typeof moreButton; readonly badgeTestID?: string; readonly text?: string | undefined }) => (
    <Pressable
      accessibilityRole="button"
      ref={extra?.buttonRef}
      accessibilityLabel={label}
      aria-expanded={extra?.expanded}
      onPress={onPress}
      style={(state) => [styles.icon, extra?.text ? styles.iconLabelled : null, (state as { hovered?: boolean }).hovered ? styles.iconHover : null, extra?.expanded ? styles.iconActive : null]}
      testID={testID}
    >
      <StrokeIcon name={icon} color={t.color.tinte} />
      {extra?.text ? <Text style={styles.iconText}>{extra.text}</Text> : null}
      {extra?.badge ? (
        <View style={[styles.badge, extra.text ? null : styles.cornerBadge]} testID={extra.badgeTestID}>
          <Text style={styles.badgeText}>{extra.badge > 9 ? '9+' : String(extra.badge)}</Text>
        </View>
      ) : null}
    </Pressable>
  )

  return (
    <View style={styles.bar} testID="eule-topbar">
      <View style={styles.brand}>
        {onBack ? <BackButton accessibilityLabel={tr('eule.back')} onPress={onBack} /> : null}
        {onOpenConversations
          ? iconButton('sidebar', tr('eule.workspace.topbar.conversationsAria'), onOpenConversations, 'eule-conversations-btn', { expanded: conversationsExpanded })
          : null}
        <OwlMark variant="tinte" size={26} />
        <Text style={styles.title} numberOfLines={1} role="heading" aria-level={1} testID="eule-topbar-title">
          {tr('eule.workspace.topbar.title')}
        </Text>
      </View>

      <View style={styles.side}>
        {connection && onOpenConnection ? <ConnectionChip view={connection} compact={compact} onPress={onOpenConnection} /> : null}
        {onOpenSessionSummary ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={tr('eule.workspace.topbar.summaryAria')}
            onPress={onOpenSessionSummary}
            style={(state) => [styles.summaryBtn, (state as { hovered?: boolean }).hovered ? styles.iconHover : null]}
            testID="eule-session-summary-btn"
          >
            <Text style={styles.summaryBtnText}>
              {compact ? tr('eule.workspace.topbar.summaryShort') : tr('eule.workspace.topbar.summary')}
            </Text>
          </Pressable>
        ) : null}
        {iconButton(menuOpen ? 'chevronUp' : 'chevronDown', [tr('eule.workspace.topbar.more'), waiting].join(', '), () => setMenuOpen(!menuOpen), 'eule-more', {
          buttonRef: moreButton, expanded: menuOpen, badge: count, badgeTestID: 'eule-hints-count', text: compact ? undefined : tr('eule.workspace.topbar.more'),
        })}
      </View>
      {menuOpen ? (
        <View style={styles.actions} testID="eule-actions">
          {iconButton('lock', tr('eule.workspace.topbar.privacyAria'), choose(onOpenPrivacy), 'eule-privacy-badge', { text: tr('eule.workspace.topbar.privacyLabel') })}
          {iconButton('bulb', `${tr('eule.workspace.topbar.hintsAria')}: ${waiting}`, choose(onTogglePanel), 'eule-hints-pill', { expanded: panelOpen, text: tr('eule.workspace.topbar.hintsLabel') })}
          {onOpenSettings ? iconButton('settings', tr('eule.workspace.topbar.settingsAria'), choose(onOpenSettings), 'eule-settings-btn', { text: tr('eule.workspace.topbar.settingsLabel') }) : null}
        </View>
      ) : null}
    </View>
  )
}

function makeStyles(t: UiTheme) {
  return {
    actions: {
      position: 'absolute', top: '100%', right: t.space.s2, zIndex: 1,
      backgroundColor: t.color.karte, borderRadius: t.radius.s, borderColor: t.color.linieFeld,
      borderWidth: 1, padding: t.space.s2, alignItems: 'flex-start',
    } as ViewStyle,
    bar: {
      zIndex: 1,
      flexWrap: 'wrap',
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: t.space.s3,
      minHeight: 56,
      paddingLeft: t.space.s2,
      paddingRight: t.space.s3,
      borderBottomWidth: 1,
      borderBottomColor: t.color.linieWeich,
      backgroundColor: t.color.grund,
    } as ViewStyle,
    side: { flexDirection: 'row', alignItems: 'center', gap: 2, flexShrink: 1 } as ViewStyle,
    // The name of the screen never gives way: on a phone the controls on the right shrink instead.
    brand: { flexDirection: 'row', alignItems: 'center', gap: t.space.s2, flexShrink: 0 } as ViewStyle,
    title: { fontFamily: t.font.display, fontWeight: t.weight.schwer, fontSize: t.size.m, color: t.color.tinte } as TextStyle,
    icon: { width: 44, height: 44, borderRadius: t.radius.s, alignItems: 'center', justifyContent: 'center' } as ViewStyle,
    iconLabelled: { width: 'auto', minWidth: 44, flexDirection: 'row', gap: t.space.s1, paddingHorizontal: t.space.s2 } as ViewStyle,
    iconText: { fontFamily: t.font.text, fontWeight: t.weight.fett, fontSize: t.size.s, color: t.color.tinte } as TextStyle,
    summaryBtn: {
      minHeight: 34,
      paddingHorizontal: t.space.s2,
      borderRadius: t.radius.s,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: t.color.karte,
      borderWidth: 1,
      borderColor: t.color.linieWeich,
    } as ViewStyle,
    summaryBtnText: { ...t.type.captionStrong, color: t.color.tinte } as TextStyle,
    iconHover: { backgroundColor: t.color.linieWeich } as ViewStyle,
    iconActive: { backgroundColor: t.color.linieWeich } as ViewStyle,
    cornerBadge: { position: 'absolute', top: 6, right: 4 } as ViewStyle,
    badge: {
      minWidth: 18,
      height: 18,
      paddingHorizontal: 4,
      borderRadius: 9,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: t.color.tinte,
    } as ViewStyle,
    badgeText: { fontFamily: t.font.text, fontWeight: t.weight.fett, fontSize: 11, color: t.color.grund } as TextStyle,
  }
}
