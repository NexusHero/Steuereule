import { useState } from 'react'
import { Text, View } from 'react-native'
import { StrokeIcon } from '../../icons/StrokeIcon'
import { useTranslation } from 'react-i18next'
import { inkOnFunke, Button, DateInput, Feld, germanDateToIso, Input, useTheme } from '@steuereule/ui'
import { findAccount, type BookingTaxKey } from '@steuereule/core'
import {
  useBusinessControllerBook,
  useBusinessControllerLock,
  useBusinessControllerPost,
  useBusinessControllerReverse,
  type BookDto,
  type BookingDraftDto,
  type JournalEntryDto,
} from '@steuereule/api-client'
import { Choice } from './Choice'
import { APP_NS } from '../../i18n/resources'
import { BusinessFrame, BusinessQueryState, Note, ProblemNote, Section } from './BusinessFrame'
import { domainReasonOf, eurosToCents, germanDay, personParams, reversalDate, type ApiProblem } from './businessKit'
import { BookEntryRow } from './BookEntryRow'
import { entryKind, type EntryKind } from './bookEntries'
import { attempt, queryProblem, useRefreshBusiness, useSingleFlight } from './useBusiness'
import { useConfirmAction } from '../../confirm/useConfirmAction'
import { BusinessReceiptUpload } from './BusinessReceiptUpload'
import type { BusinessPageProps } from './BusinessScreen'

const TAX_KEYS: readonly BookingTaxKey[] = ['none', 'vst19', 'vst7', 'ust19', 'ust7', 'steuerfrei', 'kleinunternehmer']

/** The Steuerschlüssel sits on the line it taxes: input VAT on the expense (Soll), output VAT on the income (Haben). */
function draftOf(form: { date: string; text: string; documentNumber: string; debit: string; credit: string; cents: number; taxKey: BookingTaxKey }): BookingDraftDto {
  const withKey = form.taxKey === 'none' ? {} : { taxKey: form.taxKey }
  const onDebit = form.taxKey.startsWith('vst')
  return {
    date: form.date,
    documentNumber: form.documentNumber.trim(),
    text: form.text.trim(),
    lines: [
      { account: form.debit.trim(), side: 'debit', amount: form.cents, ...(onDebit ? withKey : {}) },
      { account: form.credit.trim(), side: 'credit', amount: form.cents, ...(onDebit ? {} : withKey) },
    ],
  }
}

/** The book: entries, the state of its chain, a new booking, Storno and the Festschreibung. */
export function BookPage({ taxYear, person, business = 1, onBack }: BusinessPageProps) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const params = personParams(person, business)
  const query = useBusinessControllerBook(taxYear, params)
  const post = useBusinessControllerPost()
  const reverse = useBusinessControllerReverse()
  const lock = useBusinessControllerLock()
  const refresh = useRefreshBusiness(taxYear)
  const [problem, setProblem] = useState<ApiProblem | null>(null)
  const [adding, setAdding] = useState(false)
  const [form, setForm] = useState({ date: '', text: '', documentNumber: '', debit: '', credit: '', amount: '', taxKey: 'none' as BookingTaxKey })
  const [formError, setFormError] = useState(false)
  const [lockDate, setLockDate] = useState('')
  // One booking open at a time, and the list narrowed to what came in or went out.
  const [openEntry, setOpenEntry] = useState<number | null>(null)
  const [filter, setFilter] = useState<EntryKind | null>(null)
  const flight = useSingleFlight()
  const confirmReverse = useConfirmAction('bookingReverse')
  const confirmLock = useConfirmAction('bookLock')

  const loadProblem = queryProblem(query)
  if (query.isPending || loadProblem !== null || query.data === undefined) {
    return (
      <BusinessFrame title={tr('business.seite.buch')} onBack={onBack}>
        <BusinessQueryState pending={query.isPending} problem={loadProblem} onRetry={() => void query.refetch()} />
      </BusinessFrame>
    )
  }
  const book: BookDto = query.data.data
  const chainBroken = !book.integrity.ok || problem?.code === 'BOOK_INTEGRITY_BROKEN'
  const chainReason = problem?.code === 'BOOK_INTEGRITY_BROKEN' ? (domainReasonOf(problem.error) ?? null) : (book.integrity.reason ?? null)
  const accountLabel = (n: string) => findAccount(book.chart, n.trim())?.label ?? null

  async function submit() {
    setProblem(null)
    const cents = eurosToCents(form.amount)
    const date = germanDateToIso(form.date)
    if (cents === null || cents <= 0 || date === null || form.text.trim() === '' || form.documentNumber.trim() === '' || form.debit.trim() === '' || form.credit.trim() === '') {
      setFormError(true)
      return
    }
    setFormError(false)
    const result = await attempt(() => post.mutateAsync({ jahr: taxYear, data: draftOf({ ...form, date, cents }), ...(params ? { params } : {}) }))
    if (result.ok) {
      setAdding(false)
      setForm({ date: '', text: '', documentNumber: '', debit: '', credit: '', amount: '', taxKey: 'none' })
      refresh()
    } else setProblem(result.problem)
  }

  async function storno(entry: JournalEntryDto) {
    setProblem(null)
    const date = reversalDate(taxYear)
    const result = await attempt(() => reverse.mutateAsync({ jahr: taxYear, nummer: entry.number, data: { date, documentNumber: `Storno-${entry.number}` }, ...(params ? { params } : {}) }))
    if (result.ok) refresh()
    else setProblem(result.problem)
  }

  async function lockThrough() {
    setProblem(null)
    const through = germanDateToIso(lockDate)
    if (through === null) return setFormError(true)
    const result = await attempt(() => lock.mutateAsync({ jahr: taxYear, data: { through }, ...(params ? { params } : {}) }))
    if (result.ok) {
      setLockDate('')
      refresh()
    } else setProblem(result.problem)
  }

  const entries = [...book.entries].sort((a, b) => b.number - a.number).map((entry) => ({ entry, kind: entryKind(book.chart, entry) }))
  const count = (kind: EntryKind) => entries.filter((e) => e.kind === kind).length
  const shown = filter === null ? entries : entries.filter((e) => e.kind === filter)
  return (
    <BusinessFrame title={tr('business.seite.buch')} onBack={onBack}>
      {chainBroken ? (
        <Section>
          <Text style={{ ...t.type.bodyStrong, color: t.color.fehler }} accessibilityRole="alert" testID="buch-integritaet-fehler">
            {tr('business.buch.kette')}
          </Text>
          {chainReason ? <Text style={{ ...t.type.body, color: t.color.tinte }}>{chainReason}</Text> : null}
        </Section>
      ) : null}
      {problem !== null && problem.code !== 'BOOK_INTEGRITY_BROKEN' ? <ProblemNote problem={problem} testID="business-speichern-fehler" /> : null}

      {adding ? (
        <Section title={tr('business.buch.neu')} testID="buch-formular">
          <Feld label={tr('business.buch.datum')}>
            <DateInput value={form.date} onChange={(date) => setForm((f) => ({ ...f, date }))} min={`${taxYear}-01-01`} max={`${taxYear}-12-31`} calendarLabel={tr('datum.kalender')} accessibilityLabel={tr('business.buch.datum')} testID="buch-datum" />
          </Feld>
          <Feld label={tr('business.buch.text')}>
            <Input value={form.text} onChange={(text) => setForm((f) => ({ ...f, text }))} accessibilityLabel={tr('business.buch.text')} testID="buch-text" />
          </Feld>
          <Feld label={tr('business.buch.beleg')}>
            <Input value={form.documentNumber} onChange={(documentNumber) => setForm((f) => ({ ...f, documentNumber }))} accessibilityLabel={tr('business.buch.beleg')} testID="buch-belegnummer" />
          </Feld>
          <Feld label={tr('business.buch.soll')}>
            <Input type="numeric" mono value={form.debit} onChange={(debit) => setForm((f) => ({ ...f, debit }))} accessibilityLabel={tr('business.buch.soll')} testID="buch-soll" />
          </Feld>
          {accountLabel(form.debit) ? <Note>{accountLabel(form.debit)}</Note> : null}
          <Feld label={tr('business.buch.haben')}>
            <Input type="numeric" mono value={form.credit} onChange={(credit) => setForm((f) => ({ ...f, credit }))} accessibilityLabel={tr('business.buch.haben')} testID="buch-haben" />
          </Feld>
          {accountLabel(form.credit) ? <Note>{accountLabel(form.credit)}</Note> : null}
          <Feld label={tr('business.buch.betrag')}>
            <Input type="numeric" mono value={form.amount} onChange={(amount) => setForm((f) => ({ ...f, amount }))} placeholder="119,00" accessibilityLabel={tr('business.buch.betrag')} testID="buch-betrag" />
          </Feld>
          <Feld label={tr('business.buch.steuerschluessel')}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.s2 }}>
              {TAX_KEYS.map((key) => (
                <Choice key={key} selected={form.taxKey === key} onPress={() => setForm((f) => ({ ...f, taxKey: key }))} testID={`buch-schluessel-${key}`}>
                  {tr(`business.steuerschluessel.${key}`)}
                </Choice>
              ))}
            </View>
          </Feld>
          {formError ? <Note tone="error" testID="buch-formular-fehler">{tr('business.buch.formularFehler')}</Note> : null}
          <Button onPress={() => void flight.run(submit)} disabled={flight.busy} testID="buch-buchen">
            {tr('business.buch.buchen')}
          </Button>
        </Section>
      ) : (
        <View style={{ alignSelf: 'flex-start', marginBottom: t.space.s3 }}>
          <Button onPress={() => setAdding(true)} icon={<StrokeIcon name="plus" color={inkOnFunke(t)} size={18} />} testID="buch-neu">
            {tr('business.buch.neu')}
          </Button>
        </View>
      )}


      {entries.length > 0 ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.s2, marginBottom: t.space.s2 }} role="group" accessibilityLabel={tr('business.buch.filterLabel')} testID="buch-filter">
          <Choice selected={filter === null} onPress={() => setFilter(null)} testID="buch-filter-alle">
            {tr('business.buch.filterAlle', { count: entries.length })}
          </Choice>
          <Choice selected={filter === 'einnahme'} onPress={() => setFilter('einnahme')} testID="buch-filter-einnahme">
            {tr('business.buch.filterEinnahmen', { count: count('einnahme') })}
          </Choice>
          <Choice selected={filter === 'ausgabe'} onPress={() => setFilter('ausgabe')} testID="buch-filter-ausgabe">
            {tr('business.buch.filterAusgaben', { count: count('ausgabe') })}
          </Choice>
        </View>
      ) : null}
      <View style={{ borderTopWidth: entries.length > 0 ? 1 : 0, borderTopColor: t.color.linieWeich, marginBottom: t.space.s4 }} testID="buch-liste">
        {entries.length === 0 ? <Note testID="buch-leer">{tr('business.buch.leer')}</Note> : null}
        {entries.length > 0 && shown.length === 0 ? <Note testID="buch-filter-leer">{tr('business.buch.filterLeer')}</Note> : null}
        {shown.map(({ entry, kind }) => {
          const reversible = entry.reversalOf === null && (entry.reversedBy === undefined || entry.reversedBy === null)
          return (
            <BookEntryRow
              key={entry.number}
              entry={entry}
              kind={kind}
              chart={book.chart}
              open={openEntry === entry.number}
              onToggle={() => setOpenEntry((current) => (current === entry.number ? null : entry.number))}
              action={
                reversible ? (
                  <Button variant="ghost" disabled={flight.busy} onPress={() => confirmReverse.ask(() => void flight.run(() => storno(entry)), { nummer: entry.number })} testID={`buch-storno-${entry.number}`}>
                    {tr('business.buch.stornieren')}
                  </Button>
                ) : null
              }
            />
          )
        })}
      </View>

      <Section>
        <BusinessReceiptUpload key={`${taxYear}-${person}-${business}`} taxYear={taxYear} person={person} business={business} />
      </Section>

      <Section title={tr('business.buch.festschreiben')}>
        <Text style={{ ...t.type.small, color: t.color.tinte2 }}>{book.lockedThrough ? tr('business.buch.festBis', { datum: germanDay(book.lockedThrough) }) : tr('business.buch.nichtFest')}</Text>
        <Feld label={tr('business.buch.festBisLabel')}>
          <DateInput value={lockDate} onChange={setLockDate} min={`${taxYear}-01-01`} max={`${taxYear}-12-31`} calendarLabel={tr('datum.kalender')} accessibilityLabel={tr('business.buch.festBisLabel')} testID="buch-fest-datum" />
        </Feld>
        <Button variant="ghost" disabled={lockDate.length !== 10 || flight.busy} onPress={() => (germanDateToIso(lockDate) === null ? setFormError(true) : confirmLock.ask(() => void flight.run(lockThrough), { datum: lockDate }))} testID="buch-festschreiben">
          {tr('business.buch.festschreiben')}
        </Button>
      </Section>
      {confirmReverse.dialog}
      {confirmLock.dialog}
    </BusinessFrame>
  )
}
