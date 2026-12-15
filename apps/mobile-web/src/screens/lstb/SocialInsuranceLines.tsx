import { lazy, Suspense, useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { LSTB_EMPLOYEE_SOCIAL_LINES } from '@steuereule/core'
import { useQueryClient } from '@tanstack/react-query'
import { Button, Feld, Input, useTheme } from '@steuereule/ui'
import {
  getLstbControllerGetLinesQueryKey,
  getLstbControllerGetLstbQueryKey,
  getTaxEstimateControllerGetQueryKey,
  useLstbControllerGetLines,
  useLstbControllerSetLines,
  type LstbLinesDto,
} from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { watchSaveResult } from '../shared/saveFeedback'
import { InlineLoadFailure } from '../shared/InlineLoadFailure'
import { eurosWithCentsOrUnreadable } from '../shared/amountField'
import { parseGermanAmount } from '../shared/germanNumber'
import { LineInput, makeStyles } from './ChurchTaxLines'
import { formatMoneyIn } from '../../i18n/localeFormat'

const WageColumnEditor = lazy(async () => ({ default: (await import('./WageColumnEditor')).WageColumnEditor }))

type WholeLine = 'rvArbeitgeber' | 'rvArbeitnehmer' | 'kvArbeitnehmer' | 'pvArbeitnehmer' | 'avArbeitnehmer' | 'zuschussPv'
const WHOLE_LINES: readonly WholeLine[] = ['rvArbeitgeber', 'rvArbeitnehmer', 'kvArbeitnehmer', 'pvArbeitnehmer', 'avArbeitnehmer', 'zuschussPv']

/** Euros with cents from a text field, typed the German way (WEB-46). Empty or malformed is not a value. */
export function euroCentsFrom(text: string): number | null {
  return parseGermanAmount(text)
}

export interface SocialInsuranceLinesProps {
  readonly hasTotal?: boolean
  readonly taxYear: number
  readonly params: { readonly person: 'B' } | undefined
  /** usePendingMutations().track of the screen, so leaving waits for the save and shows a failure. */
  readonly track: (promise: Promise<unknown>) => void
}

/** LStB Zeilen 22–27, 24c and 5 (ADR-0093): the single social-security lines; the app sums 23+25+26+27. */
export function SocialInsuranceLines({ hasTotal, taxYear, params, track }: SocialInsuranceLinesProps) {
  const { t: tr, i18n } = useTranslation(APP_NS)
  const euro = (amount: number) => formatMoneyIn(i18n.language, amount, 'EUR', { minimumFractionDigits: 0, maximumFractionDigits: 2 })
  const s = makeStyles(useTheme())
  const queryClient = useQueryClient()
  const query = useLstbControllerGetLines(taxYear, params)
  const save = useLstbControllerSetLines()
  const [split, setSplit] = useState(false)
  const [expanded, setExpanded] = useState<boolean | null>(null)

  if (query.isPending) return <Text style={s.help}>{tr('lstb.zeilen.loading')}</Text>
  if (query.isError) return <InlineLoadFailure what={tr('lstb.zeilen.loadError')} error={query.error} onRetry={() => void query.refetch()} testID="lstb-zeilen-ladefehler" />
  const stored = query.data.data
  const lines = [23, 25, 26, 27]
  const terms = LSTB_EMPLOYEE_SOCIAL_LINES.map((line, i) => {
    const value = stored[line]
    return `${lines[i]} · ${value == null ? '…' : euro(value)}`
  })
  // Preserve partial entries and the editable source of an automatically summed amount.
  const showLines = expanded ?? (!hasTotal || WHOLE_LINES.some((line) => stored[line] != null))

  function commit(line: keyof LstbLinesDto, value: number | null) {
    if (stored[line] === value) return
    track(
      watchSaveResult(save.mutateAsync({ jahr: taxYear, data: { [line]: value }, ...(params ? { params } : {}) })).then(() => {
        // The server also stores the sum as the main Sozialversicherung field.
        void queryClient.invalidateQueries({ queryKey: getLstbControllerGetLinesQueryKey(taxYear, params) })
        void queryClient.invalidateQueries({ queryKey: getLstbControllerGetLstbQueryKey(taxYear, params) })
        void queryClient.invalidateQueries({ queryKey: getTaxEstimateControllerGetQueryKey(taxYear) })
      }),
    )
  }

  return (
    <View style={s.section}>
      <Text style={s.heading}>{tr('lstb.zeilen.heading')}</Text>
      <Text style={s.help}>{tr('lstb.zeilen.help')}</Text>
      {LSTB_EMPLOYEE_SOCIAL_LINES.some(line => stored[line] != null) ? (
        <View accessibilityLiveRegion="polite" testID="lstb-zeilen-summe">
          <Text style={s.heading}>{stored.sozialversicherung == null
            ? tr('lstb.zeilen.summeOffen')
            : tr('lstb.zeilen.summe', { betrag: euro(stored.sozialversicherung) })}</Text>
          <Text style={s.help}>{terms.join(' + ')}</Text>
          <Text style={s.help}>{tr('lstb.zeilen.summeHinweis')}</Text>
        </View>
      ) : null}
      <Button variant="ghost" testID="lstb-lines-toggle" onPress={() => setExpanded(!showLines)}>
        {tr(showLines ? 'lstb.zeilen.collapse' : 'lstb.zeilen.expand')}
      </Button>
      <View style={showLines ? undefined : { display: 'none' }}>
        {WHOLE_LINES.map((line) => (
          <LineInput
            key={line}
            label={tr(`lstb.zeilen.${line}`)}
            stored={stored[line]}
            onCommit={(v) => commit(line, v)}
            testID={`lstb-zeilen-${line}`}
          />
        ))}
      </View>
      <EuroCentsInput
        label={tr('lstb.zeilen.solidaritaetszuschlag')}
        stored={stored.solidaritaetszuschlag}
        onCommit={(v) => commit('solidaritaetszuschlag', v)}
        testID="lstb-zeilen-solidaritaetszuschlag"
      />
      {split ? (
        <Suspense fallback={<Text style={s.help}>{tr('lstb.zeilen.loading')}</Text>}>
          <WageColumnEditor key={taxYear + (params?.person ?? 'A')} taxYear={taxYear} params={params} track={track}
            stored={stored.wageColumns ?? null} close={() => setSplit(false)} />
        </Suspense>
      ) : <Button variant="ghost" onPress={() => setSplit(true)}>{tr(stored.wageColumns ? 'lstb.columns.edit' : 'lstb.columns.start')}</Button>}
    </View>
  )
}

function EuroCentsInput({ label, stored, onCommit, testID }: { label: string; stored: number | null; onCommit: (value: number | null) => void; testID: string }) {
  const { t: tr } = useTranslation(APP_NS)
  const format = (v: number | null) => (v === null ? '' : String(v).replace('.', ','))
  const [text, setText] = useState(format(stored))
  const [unreadable, setUnreadable] = useState(false)
  useEffect(() => setText(format(stored)), [stored])
  const commit = () => {
    const value = eurosWithCentsOrUnreadable(text)
    setUnreadable(value === 'unreadable')
    if (value !== 'unreadable') onCommit(value)
  }
  return (
    <Feld label={label} {...(unreadable ? { error: tr('betrag.unlesbar') } : {})}>
      <Input
        type="decimal"
        mono
        value={text}
        onChange={(next) => {
          setText(next)
          setUnreadable(false)
        }}
        placeholder={tr('lstb.feld.placeholderCent')}
        onSubmit={commit}
        onBlur={commit}
        accessibilityLabel={label}
        testID={testID}
      />
    </Feld>
  )
}
