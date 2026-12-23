import { wageFieldValue } from '../../forms/wageFieldValue'
import { Pressable, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { formatChf, formatEur } from '@steuereule/core'
import { useTheme } from '@steuereule/ui'
import { APP_NS } from '../../i18n/resources'
import { StrokeIcon } from '../../icons/StrokeIcon'
import type { CockpitLoadedProps } from './cockpitTypes'
import { tileById, type TileFacts } from '../shared/tiles'
import type { Person, Topic, Tr } from './reviewTopics'

const titles = {
  lstb: 'cockpit.reading.shortPay', ch: 'cockpit.reading.shortCh', rente: 'cockpit.reading.shortPension',
  kinder: 'cockpit.reading.shortChild', kapital: 'cockpit.reading.shortCapital',
} as const

type Phrase = { label?: string; id: string; sentence: string; value: string; open: () => void }

function topicSentence(tr: Tr, row: Topic, open: () => void, summary: boolean): Phrase {
  const { data, value, id } = row
  if (data.kind === 'allowance') {
    const key = data.saved === null ? 'cockpit.reading.unknownLine' : data.saved ? 'cockpit.reading.allowanceLine' : 'cockpit.reading.outsideLine'
    return { id, open, value: data.amount, sentence: tr(key, { amount: data.amount }) }
  }
  if (data.kind === 'rent') {
    const key = data.field.kind === 'erfasst' ? 'cockpit.reading.rentLine' : 'cockpit.reading.rentUnknown'
    return { id, open, value, sentence: row.label + ' · ' + tr(key, { value }) }
  }
  if (data.saved === null && data.calculated === null) return { id, open, value: summary ? value : row.label, sentence: tr('cockpit.reading.missingDays', { route: row.label }) }
  const key = data.saved === null ? 'cockpit.reading.autoDays' : 'cockpit.reading.travelLine'
  const distance = data.distance == null ? '' : ' ' + tr('cockpit.reading.distance', { km: data.distance })
  return { id, open, value, sentence: tr(key, { route: row.label, value }) + distance }
}

function Sentence({ phrase }: { phrase: Phrase }) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const { sentence, value, id, open } = phrase
  const at = sentence.lastIndexOf(value)
  return <Pressable testID={'review-' + id} accessibilityRole="button" accessibilityHint={tr('cockpit.reading.entry')} onPress={open}
    style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.s2, minHeight: 48 }}>
    <Text style={{ ...t.type.subhead, color: t.color.tinte2, flex: 1, fontVariant: ['tabular-nums'] }}>
      {at < 0 ? sentence : <>{sentence.slice(0, at)}<Text style={{ color: t.color.tinte, textDecorationLine: 'underline' }}>{value}</Text>{sentence.slice(at + value.length)}</>}
    </Text>
    <StrokeIcon name="chevronRight" size={18} color={t.color.tinte2} />
  </Pressable>
}

interface Props { page: CockpitLoadedProps; topics: Topic[]; facts: TileFacts; select: (id: string) => void; summary?: boolean }

export function Reading({ page, topics, facts, select, summary = false }: Props) {
  const { t: tr } = useTranslation(APP_NS)
  const t = useTheme()
  function addCosts(entries: Phrase[]) {
    for (const row of topics) {
      const data = row.data
      if (data.kind !== 'rent') continue
      const property = facts.rental?.properties.find(p => p.id === data.propertyId)
      const costs = property?.werbungskosten
      const interest = property?.schuldzinsen
      const edit = () => page.onOpenTile(tileById('vermietung'), true)
      if (costs?.kind === 'erfasst' && costs.value != null) {
        const value = formatEur(costs.value)
        entries.push({ id: 'cost-' + row.id, value, sentence: tr('cockpit.reading.costs', { property: row.label, value }), open: edit })
      }
      if (interest && /^\d+$/.test(interest)) {
        const value = formatEur(Number(interest))
        entries.push({ id: 'interest-' + row.id, value, sentence: tr('cockpit.reading.interest', { property: row.label, value }), open: edit })
      }
    }
  }
  function person(who: Person) {
    const record = who === 'A' ? facts : facts.partner
    if (!record || (who === 'B' && !facts.partner?.joint)) return null
    const entries: Phrase[] = []
    function add(tile: 'lstb' | 'ch' | 'rente' | 'kapital' | 'kinder', sentence: string, value: string) {
      if (who === 'A' && facts.pendingTiles?.has(tile)) return
      entries.push({ label: tr(titles[tile]), id: tile + '-' + who, sentence, value, open: () => {
        if (who === 'B' && tile !== 'kapital' && tile !== 'kinder') page.onOpenPartner?.(tile === 'ch' ? 'schweiz' : tile, page.partnerName)
        else page.onOpenTile(tileById(tile), true)
      } })
    }
    const wage = record.lstb?.bruttoarbeitslohn
    const gross = record.ch ? wageFieldValue(record.ch, 'bruttolohn-total') : null
    const pension = record.pension?.jahresbetrag
    if (wage?.kind === 'erfasst' && wage.value != null) add('lstb', tr('cockpit.reading.salaryLine', { value: formatEur(wage.value) }), formatEur(wage.value))
    if (gross != null) add('ch', tr('cockpit.reading.swissLine', { value: formatChf(gross) }), formatChf(gross))
    if (pension?.kind === 'erfasst' && pension.value != null) add('rente', tr('cockpit.reading.pensionLine', { value: formatEur(pension.value) }), formatEur(pension.value))
    for (const topic of topics.filter(row => row.person === who)) entries.push({
      ...topicSentence(tr, topic, () => select(topic.id), summary), label: topic.label,
    })
    if (who === 'A') {
      if (!summary) addCosts(entries)
      const income = facts.capital?.kapitalertraege
      if (income?.kind === 'erfasst' && income.value != null) add('kapital', tr('cockpit.reading.capitalLine', { value: formatEur(income.value) }), formatEur(income.value))
      const count = facts.children?.count
      if (count) add('kinder', tr('cockpit.reading.childLine', { count, value: count }), String(count))
    }
    if (!entries.length) return null
    if (summary) return <View>
      {entries.map(entry => <Pressable key={entry.id} accessibilityRole="button" onPress={entry.open} testID={'summary-' + entry.id}
        style={{ minHeight: 56, flexWrap: 'wrap', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
          gap: t.space.s2, borderBottomWidth: t.space.kontur, borderColor: t.color.linieWeich, paddingVertical: t.space.s2 }}>
        <View style={{ flexGrow: 1, flexBasis: 132 }}>
          <Text style={{ ...t.type.bodyStrong, color: t.color.tinte }}>{entry.label}</Text>
          {facts.partner?.joint && <Text style={{ ...t.type.small, color: t.color.tinte2 }}>{tr('cockpit.reading.person', { person: who })}</Text>}
        </View>
        <Text style={{ ...t.type.itemTitle, color: t.color.tinte, fontVariant: ['tabular-nums'] }}>{entry.value}</Text>
        <StrokeIcon name="chevronRight" size={16} color={t.color.tinte2} />
      </Pressable>)}
    </View>
    return <View style={{ gap: t.space.s2 }}>
      {facts.partner?.joint && <Text style={{ ...t.type.label, color: t.color.tinte2 }}>{tr('cockpit.reading.person', { person: who })}</Text>}
      {entries.map(entry => <Sentence key={entry.id} phrase={entry} />)}
    </View>
  }
  const a = person('A')
  const b = facts.partner?.pending ? null : person('B')
  if (summary) return <>{a}{b}</>
  const note = { ...t.type.small, color: t.color.tinte2 }
  return <>
    {a}{b}
    {facts.failedTiles?.size || facts.partner?.failed ? <Text style={note}>{tr('cockpit.reading.readMissing')}</Text>
      : <Text style={note}>{tr(a || b ? 'cockpit.reading.readHelp' : 'cockpit.reading.reviewEmpty')}</Text>}
  </>
}
