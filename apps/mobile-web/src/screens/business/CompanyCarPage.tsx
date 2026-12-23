import { useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, Feld, Input, useTheme } from '@steuereule/ui'
import { useBusinessControllerBookCompanyCar, useBusinessControllerCompanyCar, useBusinessControllerCompanyCarBookFacts, type CompanyCarBookFactsDto, type CompanyCarInputDto, type CompanyCarResultDto } from '@steuereule/api-client'
import { logbookPrivateShare, monthsInBusinessFrom } from '@steuereule/core'
import { APP_NS } from '../../i18n/resources'
import { formatNumberIn } from '../../i18n/localeFormat'
import { BusinessFrame, Figure, Note, ProblemNote, Section } from './BusinessFrame'
import { Choice } from './Choice'
import { personParams, plainEuro, type ApiProblem } from './businessKit'
import { attempt, useRefreshBusiness, useSingleFlight } from './useBusiness'
import { parseGermanAmount, parseGermanDecimal, wageInputText } from '../../forms/germanNumber'
import type { BusinessPageProps } from './businessPages'

const DRIVES = ['verbrenner', 'elektro', 'hybrid'] as const
const METHODS = ['pauschal', 'fahrtenbuch'] as const
type Drive = (typeof DRIVES)[number]
type Method = (typeof METHODS)[number]

/** Whole numbers the user typed; empty is absent, anything else invalid. */
function whole(raw: string | undefined): number | undefined | null {
  if (raw === undefined || raw.trim() === '') return undefined
  const n = parseGermanAmount(raw)
  return Number.isSafeInteger(n) ? n : null
}

// Display only. The API receives the two distances so it can keep their exact ratio.
function logbookHint(values: Readonly<Record<string, string>>, language: string) {
  const ratio = values.privatePercent?.trim() ? null : logbookPrivateShare(whole(values.privateKm) ?? undefined, whole(values.totalKm) ?? undefined)
  return {
    shareText: ratio === null ? '' : formatNumberIn(language, ratio * 100, { maximumFractionDigits: 4 }),
    invalidDistance: Boolean(values.privateKm?.trim()) && ratio === null,
  }
}

/**
 * The private use of a business car (ADR-0101 §22): 1 %-Regel or Fahrtenbuch, the trips home–business,
 * the VAT on the Wertabgabe. The page computes first and books only on „Buchen“.
 */
export function CompanyCarPage({ taxYear, person, business = 1, onBack }: BusinessPageProps) {
  const t = useTheme()
  const { t: tr, i18n } = useTranslation(APP_NS)
  const params = personParams(person, business)
  const compute = useBusinessControllerCompanyCar()
  const book = useBusinessControllerBookCompanyCar()
  const refresh = useRefreshBusiness(taxYear)
  const [drive, setDrive] = useState<Drive>('verbrenner')
  const [method, setMethod] = useState<Method>('pauschal')
  const [over50, setOver50] = useState(true)
  const [values, setValues] = useState<Readonly<Record<string, string>>>({ monthsInBusiness: '12' })
  // The months follow the acquisition date until the user types them (a sale during the year).
  const monthsTyped = useRef(false)
  const [preview, setPreview] = useState<{ key: string; result: CompanyCarResultDto } | null>(null)
  const keyOfInputs = JSON.stringify([taxYear, person, business, drive, method, over50, values])
  const result = preview?.key === keyOfInputs ? preview.result : null
  const [problem, setProblem] = useState<ApiProblem | null>(null)
  const [invalid, setInvalid] = useState(false)
  const [bookedKey, setBookedKey] = useState<string | null>(null)
  const booked = bookedKey === keyOfInputs
  const flight = useSingleFlight()
  // The book and the register already hold the car's costs (ADR-0101 §22): they fill the fields still empty.
  const bookFacts = useBusinessControllerCompanyCarBookFacts(taxYear, params).data?.data as CompanyCarBookFactsDto | undefined
  const [filledFromBook, setFilledFromBook] = useState(false)
  useEffect(() => {
    if (bookFacts?.kind !== 'buch') return
    const known: Record<string, string> = {}
    for (const key of ['totalCostsEur', 'depreciationEur', 'leasingEur', 'costsWithInputVatEur'] as const) {
      const value = bookFacts[key]
      if (value !== null && value > 0) known[key] = wageInputText(value)
    }
    if (bookFacts.acquired !== null) known.acquired = bookFacts.acquired
    if (Object.keys(known).length === 0) return
    const manual = monthsTyped.current
    setValues((current) => {
      const additions = Object.fromEntries(Object.entries(known).filter(([key]) => (current[key] ?? '').trim() === ''))
      const automatic = additions.acquired && !manual ? monthsInBusinessFrom(additions.acquired, taxYear) : null
      if (automatic !== null) additions.monthsInBusiness = String(automatic)
      return { ...current, ...additions }
    })
    setFilledFromBook(true)
  }, [bookFacts, taxYear])

  const months = whole(values.monthsInBusiness)
  const invalidMonths = months == null || months < 1 || months > 12
  function input(): CompanyCarInputDto | null {
    if (invalidMonths) return null
    const n = (key: string) => {
      const raw = values[key]?.trim()
      if (!raw) return undefined
      if (key.endsWith('Eur')) return parseGermanAmount(raw)
      if (key === 'batteryKwh' || key === 'privatePercent') return parseGermanDecimal(raw)
      return whole(raw)
    }
    const numbers = ['listPriceGrossEur', 'co2GPerKm', 'electricRangeKm', 'batteryKwh', 'totalCostsEur', 'depreciationEur', 'leasingEur', 'totalKm', 'costsWithInputVatEur', 'distanceKm', 'days', 'privatePercent', 'privateKm'].map((k) => [k, n(k)] as const)
    if (numbers.some(([, v]) => v === null)) return null
    const get = (k: string) => numbers.find(([key]) => key === k)?.[1] ?? undefined
    const listPrice = get('listPriceGrossEur')
    const acquired = (values.acquired ?? '').trim()
    if (listPrice === undefined || !/^\d{4}-\d{2}-\d{2}$/.test(acquired)) return null
    const optional = (k: keyof CompanyCarInputDto, v: number | undefined) => (v === undefined ? {} : { [k]: v })
    const distance = get('distanceKm')
    const days = get('days')
    const percent = get('privatePercent')
    if (percent !== undefined && percent > 100) return null
    const privateKm = get('privateKm')
    if (method === 'fahrtenbuch' && privateKm !== undefined &&
        (percent !== undefined || logbookPrivateShare(privateKm, get('totalKm')) === null)) return null
    return {
      drive,
      acquired,
      listPriceGrossEur: listPrice,
      businessShareOver50: over50,
      monthsInBusiness: months,
      method,
      ...optional('co2GPerKm', get('co2GPerKm')),
      ...optional('electricRangeKm', get('electricRangeKm')),
      // Only what the page shows: the battery for a car bought before 2023, the leasing by logbook.
      ...(drive !== 'verbrenner' && acquired < '2023-01-01' ? optional('batteryKwh', get('batteryKwh')) : {}),
      ...optional('totalCostsEur', get('totalCostsEur')),
      ...optional('depreciationEur', get('depreciationEur')),
      ...(method === 'fahrtenbuch' ? optional('leasingEur', get('leasingEur')) : {}),
      ...(method === 'fahrtenbuch' ? {
        ...optional('totalKm', get('totalKm')),
        ...optional('costsWithInputVatEur', get('costsWithInputVatEur')),
        ...(percent !== undefined ? { privateShare: Number(String(percent) + 'e-2') } : optional('privateKm', privateKm)),
      } : {}),
      ...(distance !== undefined && days !== undefined ? { commute: { distanceKm: distance, days } } : {}),
    }
  }

  async function run(kind: 'compute' | 'book') {
    setProblem(null)
    if (kind === 'book' && (booked || result?.kind !== 'berechnet')) return
    const data = input()
    if (data === null) return setInvalid(true)
    setInvalid(false)
    const args = { jahr: taxYear, data, ...(params ? { params } : {}) }
    if (kind === 'compute') {
      const outcome = await attempt(() => compute.mutateAsync(args))
      if (outcome.ok) setPreview({ key: keyOfInputs, result: outcome.response.data as CompanyCarResultDto })
      else setProblem(outcome.problem)
      return
    }
    const outcome = await attempt(() => book.mutateAsync(args))
    if (outcome.ok) {
      setBookedKey(keyOfInputs)
      refresh()
    } else setProblem(outcome.problem)
  }

  const field = (key: string, opts: { placeholder?: string } = {}) => (
    <Feld key={key} label={tr(`business.kfz.feld.${key}`)}>
      <Input
        type={key === 'acquired' ? 'text' : 'numeric'}
        mono
        value={values[key] ?? ''}
        onChange={(v) => {
          setInvalid(false)
          if (key === 'monthsInBusiness') monthsTyped.current = true
          setValues((s) => {
            const next = { ...s, [key]: v }
            const fromDate = key === 'acquired' && !monthsTyped.current ? monthsInBusinessFrom(v.trim(), taxYear) : null
            return fromDate === null ? next : { ...next, monthsInBusiness: String(fromDate) }
          })
        }}
        placeholder={opts.placeholder || '–'}
        accessibilityLabel={tr(`business.kfz.feld.${key}`)}
        testID={`kfz-${key}`}
      />
    </Feld>
  )
  const { shareText, invalidDistance } = logbookHint(values, i18n.language)
  const derivedShareNote =
    !shareText ? null : (
      <Note key="privatanteil-berechnet" testID="kfz-privatanteil-berechnet">
        {tr('business.kfz.privatanteilBerechnet', { prozent: shareText })}
      </Note>
    )
  // § 6 Abs. 1 Nr. 4 Satz 2 Nr. 1 EStG: the battery deduction is only for cars bought before 2023.
  const acquiredBefore2023 = (values.acquired ?? '') < '2023-01-01'
  const row = { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: t.space.s2, marginBottom: t.space.s3 }

  return (
    <BusinessFrame title={tr('business.seite.firmenwagen')} onBack={onBack} testID="firmenwagen-seite">
      <Note>{tr('business.kfz.hinweis')}</Note>
      {filledFromBook ? <Note testID="kfz-aus-dem-buch">{tr('business.kfz.ausDemBuch')}</Note> : null}
      {bookFacts?.kind === 'mehrereFahrzeuge' ? <Note tone="warn" testID="kfz-mehrere-fahrzeuge">{tr('business.kfz.mehrereFahrzeuge')}</Note> : null}
      <Section title={tr('business.kfz.fahrzeug')}>
        <View style={row}>
          {DRIVES.map((d) => (
            <Choice key={d} selected={drive === d} onPress={() => setDrive(d)} testID={`kfz-antrieb-${d}`}>
              {tr(`business.kfz.antrieb.${d}`)}
            </Choice>
          ))}
        </View>
        {field('listPriceGrossEur')}
        {field('acquired', { placeholder: 'JJJJ-MM-TT' })}
        {drive === 'hybrid' ? [field('co2GPerKm'), field('electricRangeKm')] : null}
        {drive !== 'verbrenner' && acquiredBefore2023 ? field('batteryKwh') : null}
        {field('monthsInBusiness')}
        {invalid && invalidMonths ? <Note tone="error" testID="kfz-monate-pruefen">{tr('business.kfz.monatePruefen')}</Note> : null}
      </Section>
      <Section title={tr('business.kfz.methode')}>
        <View style={row}>
          {METHODS.map((m) => (
            <Choice key={m} selected={method === m} onPress={() => setMethod(m)} testID={`kfz-methode-${m}`}>
              {tr(`business.kfz.methoden.${m}`)}
            </Choice>
          ))}
        </View>
        <View style={row}>
          <Choice selected={over50} onPress={() => setOver50(true)} testID="kfz-ueber50-ja">
            {tr('business.kfz.ueber50.ja')}
          </Choice>
          <Choice selected={!over50} onPress={() => setOver50(false)} testID="kfz-ueber50-nein">
            {tr('business.kfz.ueber50.nein')}
          </Choice>
        </View>
        {field('totalCostsEur')}
        {method === 'fahrtenbuch' ? [field('depreciationEur'), field('leasingEur'), field('totalKm'), field('privateKm'), derivedShareNote, field('privatePercent', { placeholder: shareText }), field('costsWithInputVatEur')] : drive !== 'verbrenner' ? field('depreciationEur') : null}
      </Section>
      <Section title={tr('business.kfz.wege')}>
        {field('distanceKm')}
        {field('days')}
      </Section>
      {invalid && !invalidMonths ? <Note tone="error">{tr(method === 'fahrtenbuch' && invalidDistance ? 'business.kfz.kilometerPruefen' : 'business.kfz.ungueltig')}</Note> : null}
      <ProblemNote problem={problem} />
      <Button variant="ghost" onPress={() => void flight.run(() => run('compute'))} disabled={flight.busy} testID="kfz-berechnen">
        {tr('business.kfz.berechnen')}
      </Button>
      {result !== null ? <CarResult result={result} /> : null}
      {result?.kind === 'berechnet' && !booked ? (
        <Button onPress={() => void flight.run(() => run('book'))} disabled={flight.busy} testID="kfz-buchen">
          {tr('business.kfz.buchen')}
        </Button>
      ) : null}
      {booked ? <Note testID="kfz-gebucht">{tr('business.kfz.gebucht')}</Note> : null}
    </BusinessFrame>
  )
}

function CarResult({ result }: { readonly result: CompanyCarResultDto }) {
  const { t: tr } = useTranslation(APP_NS)
  if (result.kind === 'nicht_zulaessig') return <Note tone="warn" testID="kfz-nicht-zulaessig">{tr('business.kfz.nichtZulaessig')}</Note>
  if (result.kind === 'offen') return <Note tone="warn" testID="kfz-offen">{tr('business.kfz.offen')}</Note>
  return (
    <Section testID="kfz-ergebnis">
      {result.factor !== undefined && result.factor !== 1 ? <Note>{tr('business.kfz.bruchteil', { anteil: String(result.factor).replace('.', ',') })}</Note> : null}
      <Figure strong label={tr('business.kfz.privatanteil')} value={plainEuro(result.privateUseEur ?? 0)} testID="kfz-privatanteil" />
      {result.vat ? <Figure label={tr('business.kfz.umsatzsteuer')} value={plainEuro(result.vat.vatEur)} testID="kfz-ust" /> : null}
      {result.commute ? <Figure label={tr('business.kfz.wegeNichtAbziehbar')} value={plainEuro(result.commute.nonDeductibleEur)} testID="kfz-wege" /> : null}
      {result.capped ? <Note>{tr('business.kfz.gedeckelt')}</Note> : null}
    </Section>
  )
}
