import type { ReactNode } from 'react'
import { Pressable, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useTheme } from '@steuereule/ui'
import { findAccount, type ChartOfAccounts } from '@steuereule/core'
import type { JournalEntryDto } from '@steuereule/api-client'
import { StrokeIcon } from '../../icons/StrokeIcon'
import { APP_NS } from '../../i18n/resources'
import { germanDay, plainCents } from './businessKit'
import { entryAmount, entryAmountText, type EntryKind } from './bookEntries'

export interface BookEntryRowProps {
  readonly entry: JournalEntryDto
  readonly kind: EntryKind
  readonly chart: ChartOfAccounts
  readonly open: boolean
  readonly onToggle: () => void
  /** What can be done with the booking, shown once it is open: the page's Storno, which asks first. */
  readonly action?: ReactNode
}

/**
 * One booking as two lines: what and how much, then when and under which number. Its accounts and the
 * Storno fold out on a tap, so the list reads as a list and the one action that cannot be undone is a step away.
 */
export function BookEntryRow({ entry, kind, chart, open, onToggle, action }: BookEntryRowProps) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const reversed = entry.reversedBy !== undefined && entry.reversedBy !== null
  // A reversed booking and its Storno cancel each other: both step back.
  const quiet = reversed || entry.reversalOf !== null
  const ink = quiet ? t.color.tinte2 : t.color.tinte
  const meta = [germanDay(entry.date), entry.documentNumber, entry.reversalOf !== null ? tr('business.buch.stornoZu', { nummer: entry.reversalOf }) : null, reversed ? tr('business.buch.storniert') : null].filter(Boolean).join(' · ')
  return (
    <View style={{ borderBottomWidth: 1, borderBottomColor: t.color.linieWeich }} testID={`buch-eintrag-${entry.number}`}>
      <Pressable accessibilityRole="button" aria-expanded={open} accessibilityState={{ expanded: open }} onPress={onToggle} style={{ minHeight: 56, paddingVertical: t.space.s2, flexDirection: 'row', alignItems: 'center', gap: t.space.s2 }} testID={`buch-auf-${entry.number}`}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: t.space.s3 }}>
            <Text style={{ ...t.type.bodyStrong, color: ink, flexShrink: 1 }}>{`${entry.number} · ${entry.text}`}</Text>
            <Text style={{ ...t.type.figure, color: ink, fontVariant: ['tabular-nums'], ...(reversed ? { textDecorationLine: 'line-through' as const } : {}) }}>{entryAmountText(kind, entryAmount(entry))}</Text>
          </View>
          <Text style={{ ...t.type.small, color: t.color.tinte2 }}>{meta}</Text>
        </View>
        <StrokeIcon name={open ? 'chevronUp' : 'chevronDown'} size={16} color={t.color.tinte2} />
      </Pressable>
      {open ? (
        <View style={{ paddingBottom: t.space.s3, gap: t.space.s1 }} testID={`buch-details-${entry.number}`}>
          {entry.lines.map((line, index) => (
            <View key={index} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: t.space.s3 }}>
              <Text style={{ ...t.type.small, color: t.color.tinte2, flexShrink: 1 }}>
                {`${line.side === 'debit' ? tr('business.buch.sollKurz') : tr('business.buch.habenKurz')} ${line.account}${findAccount(chart, line.account.trim()) ? ` · ${findAccount(chart, line.account.trim())!.label}` : ''}`}
              </Text>
              <Text style={{ ...t.type.small, color: t.color.tinte2, fontVariant: ['tabular-nums'] }}>{plainCents(line.amount)}</Text>
            </View>
          ))}
          {action ? <View style={{ alignSelf: 'flex-start', marginTop: t.space.s1 }}>{action}</View> : null}
        </View>
      ) : null}
    </View>
  )
}
