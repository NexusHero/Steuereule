import { formatNumberIn } from '../../i18n/localeFormat'
import { useState } from 'react'
import { Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, Card, useTheme } from '@steuereule/ui'
import { type Answers, amountFromAnswer, employeeFromAnswers, GERMAN_JOB_TOO, hasWageJob, incomeTypesFromAnswers, employmentCoverage, formatChf, formatEuroCents, GERMAN_STATES, SWISS_CANTONS } from '@steuereule/core'
import {
  useCapitalControllerGet, useChSalaryCertificateControllerGet, useCommuteControllerGet, useLinkControllerGet,
  useInterviewControllerGetInterview, useLstbControllerGetLstb, usePensionControllerGet, useRentalControllerGet,
  type CommuteInputsDto, type ReceiptResponseDto,
} from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { ReceiptLocation } from './ReceiptLocation'
import { useReceiptInbox } from '../../lib/receipts/useReceiptInbox'

type Preview = (doc: ReceiptResponseDto) => void
type Review = { year: number; docs: ReceiptResponseDto[]; preview: Preview; focus: Preview }
type Value = { kind: string; value?: number }
interface Source extends Review {
  label: string
  screen: string
  field: string
  amount: number | undefined
  person?: 'A' | 'B' | undefined
  instance?: string
  appliedAmount?: number
  expected?: boolean
  kind?: string
}

function statusLabel(value: string | undefined, amount: number | undefined, applied: number | undefined) {
  if (value == null) return 'evidenceReview.assigned'
  if (amount == null || !value.trim() || Number(value) !== amount) return 'evidenceReview.different'
  if (applied == null) return 'evidenceReview.effective'
  if (amount === 0) return 'evidenceReview.zero'
  return applied === amount ? 'evidenceReview.active' : 'evidenceReview.inactive'
}

function SourceRow({ year, docs, preview, expected, appliedAmount, label, amount, screen, field, person, instance, kind }: Source) {
  const { t } = useTranslation(APP_NS)
  const theme = useTheme()
  const matching = docs.flatMap(doc => {
    if (doc.duplicateOf) return []
    const taken = doc.filledFields.find(f => f.taxYear === year && f.screen === screen && f.field === field &&
      (person == null || f.person === person) && (f.instance ?? undefined) === instance)
    const assigned = kind && doc.kind === kind && doc.assignment.kind === 'zugeordnet' && doc.assignment.taxYear === year &&
      (!person || (doc.holderTaxYear === year && doc.holders.includes(person)))
    if (!taken && !assigned) return []
    return [{ doc, taken, value: taken?.value, status: t(statusLabel(taken?.value, amount, appliedAmount)) }]
  })
  const priorCount = screen === 'rente' && person ? docs.filter(doc => doc.kind === kind && !doc.duplicateOf &&
    doc.assignment.kind === 'zugeordnet' && doc.assignment.taxYear === year - 1 &&
    doc.holderTaxYear === year - 1 && doc.holders.includes(person)).length : 0
  if (expected === false && amount == null && !matching.length && !priorCount) return null
  const money = screen === 'chLohnausweis' ? formatChf : formatEuroCents
  return <View style={{ marginTop: theme.space.s2 }}>
    <Text style={{ ...theme.type.labelStrong, color: theme.color.tinte }}>{label} · {amount == null ? t('evidenceReview.blank') : money(amount)}</Text>
    {!matching.length && <Text style={{ ...theme.type.small, color: theme.color.tinte2 }}>{t('evidenceReview.missing')}</Text>}
    {priorCount > matching.length && <Text style={{ ...theme.type.small, color: theme.color.tinte }}>
      {t('evidenceReview.priorPensions', { previous: priorCount, current: matching.length })}
    </Text>}
    {matching.map(({ doc, status, value, taken }, index) => <View key={doc.id}>
      {screen === 'rente' && <Text style={{ ...theme.type.labelStrong, color: theme.color.tinte }}>
        {t('evidenceReview.pensionSource', { number: index + 1 })}
        {value?.trim() && Number.isFinite(Number(value)) ? ' · ' + money(Number(value)) : ''}
      </Text>}
      <Text style={{ ...theme.type.small, color: theme.color.tinte2 }}>{doc.fileName} · {status}</Text>
      {doc.hasFile && taken && (field === 'spenden-betrag' || field === 'bruttolohn-total') &&
        <ReceiptLocation key={taken.actionId + year + taken.value + taken.person} doc={doc} year={year} field={field} person={taken.person} value={taken.value} />}
      {doc.hasFile && <Button variant="leise" onPress={() => preview(doc)}>{t('evidenceReview.open')}</Button>}
    </View>)}
  </View>
}

function MonthRows({ year, inputs }: { year: number; inputs: CommuteInputsDto }) {
  const { t } = useTranslation(APP_NS)
  const theme = useTheme()
  const months = employmentCoverage(year, [
    { from: inputs.periodFrom, to: inputs.periodTo, region: inputs.publicHolidayRegion },
    ...(inputs.secondFrom || inputs.secondTo || inputs.secondOneWayKm != null || inputs.secondPublicHolidayRegion ?
      [{ from: inputs.secondFrom, to: inputs.secondTo, region: inputs.secondPublicHolidayRegion }] : []),
  ])
  const location = (region: string | null) => {
    if (SWISS_CANTONS.some(c => c === region)) return 'CH ' + region
    if (GERMAN_STATES.some(s => s === region)) return 'DE ' + region
    return t('evidenceReview.unknown')
  }
  if (!months) return <Text>{t('evidenceReview.invalid')}</Text>
  return <View>{months.map(({ regions, missing, parallel }, index) =>
    <Text key={index} style={{ ...theme.type.small, color: theme.color.tinte, marginTop: theme.space.s1 }}>
      {[String(index + 1).padStart(2, '0'), ...regions.map(location),
        missing ? t('evidenceReview.gap', { days: missing }) : '',
        parallel ? t('evidenceReview.overlap', { days: parallel }) : ''].filter(Boolean).join(' · ')}
    </Text>)}</View>
}

const entered = (item?: Value) => item?.kind === 'erfasst' ? item.value : undefined
function hasPeriod(inputs: CommuteInputsDto, job?: string) {
  return hasWageJob(job) || !!(inputs.periodFrom || inputs.periodTo || inputs.oneWayKm != null || inputs.publicHolidayRegion)
}

function PersonReview({ person, answers, ...review }: Review & { answers: Answers; person: 'A' | 'B' }) {
  const { t, i18n } = useTranslation(APP_NS)
  const theme = useTheme()
  const { year } = review
  const prefix = person === 'A' ? '' : 'partner-' as const
  const job = answers[`${prefix}job`]
  const swiss = answers[`${prefix}ausland`] === 'Ja, in die Schweiz'
  const german = hasWageJob(job) && (!swiss || answers[`${prefix}de-job`] === GERMAN_JOB_TOO)
  const params = person === 'A' ? undefined : { person }
  const route = useCommuteControllerGet(year, params)
  const de = useLstbControllerGetLstb(year, params)
  const ch = useChSalaryCertificateControllerGet(year, params)
  const pension = usePensionControllerGet(year, params)
  const inputs = route.data?.data.inputs
  const wage = ch.data?.data.items?.find(i => i.kind === 'Bruttolohn')
  const gross = wage?.amountChf ?? entered(ch.data?.data.fields?.find(f => f.id === 'bruttolohn-total'))
  const facts = ch.data?.data.nGre
  const included = facts?.familienzulagenImBruttolohn
  const queries = [route, de, ch, pension]
  if (queries.some(q => q.isPending)) return <Text>{t('evidenceReview.loading')}</Text>
  return <View style={{ marginTop: theme.space.s4 }}>
    <Text style={{ ...theme.type.labelStrong, color: theme.color.tinte }}>{t('evidenceReview.person', { person })} · {year}</Text>
    {queries.some(q => q.isError) && <Text>{t('evidenceReview.partial')}</Text>}
    {inputs && hasPeriod(inputs, job) && <MonthRows year={year} inputs={inputs} />}
    {de.data && <SourceRow {...review} person={person} expected={german} kind="Lohnsteuerbescheinigung" label={'DE · ' + t('evidenceReview.gross')}
      screen="lstb" field="bruttoarbeitslohn" amount={entered(de.data.data.bruttoarbeitslohn)} />}
    {ch.data && <SourceRow {...review} person={person} expected={swiss} kind="Lohnausweis" label={'CH · ' + t('evidenceReview.gross')}
      screen="chLohnausweis" field="bruttolohn-total" amount={gross} />}
    {wage && <Text>{t('reconcile.fx', {
      mode: wage.exchangeRate.mode ? t(`reconcile.${wage.exchangeRate.mode}`) : t('evidenceReview.unknown'),
      period: wage.exchangeRate.month ?? year, amount: formatChf(wage.amountChf), rate: formatNumberIn(i18n.language,wage.exchangeRate.rate,{maximumFractionDigits:8}), total: formatEuroCents(wage.amountEur),
    })}</Text>}
    {facts?.familienzulagenChf != null && <Text>{t('evidenceReview.bonus')} · {formatChf(facts.familienzulagenChf)} · {
      included == null ? t('evidenceReview.check') : included ? t('evidenceReview.inside') : t('evidenceReview.outside')}</Text>}
    {pension.data && <SourceRow {...review} person={person} expected={job === 'Rente' || !!pension.data.data.kind} kind="Rentenbezugsmitteilung" label={t('evidenceReview.pension')}
      screen="rente" field="jahresbetrag" amount={entered(pension.data.data.jahresbetrag)} />}
  </View>
}

function InterviewReview({ answers, ...review }: Review & { answers: Answers }) {
  const { t } = useTranslation(APP_NS)
  const figures = employeeFromAnswers(answers)
  const rows = [
    ['spenden-betrag', 'spenden', figures.donations],
    ['fortbildung-kosten', 'fortbildung', figures.trainingCosts],
    ['umzug-kosten', 'umzug', figures.relocationCosts],
  ] as const
  return <>{rows.map(([field, gate, appliedAmount]) =>
    <SourceRow key={field} {...review} screen="interview" field={field} expected={answers[gate] === 'Ja'}
      label={t(`katalog.questions.${field}`)} appliedAmount={appliedAmount} amount={amountFromAnswer(answers[field]) ?? undefined} />)}</>
}

function YearReview(review: Review) {
  const { t } = useTranslation(APP_NS)
  const { year, docs } = review
  const interview = useInterviewControllerGetInterview(year)
  const answers: Answers = Object.fromEntries(Object.entries(interview.data?.data.answers ?? {}).map(([key, value]) => [key, String(value)]))
  const incomes = incomeTypesFromAnswers(answers)
  const link = useLinkControllerGet(year)
  const investments = useCapitalControllerGet(year)
  const rentals = useRentalControllerGet(year)
  const capital = investments.data?.data
  const prior = docs.filter(d => d.assignment.kind === 'zugeordnet' && d.assignment.taxYear === year - 1 && !d.duplicateOf)
  const pending = docs.filter(d => d.processing.open && (d.assignment.taxYear === year || d.processing.draftsTaxYear === year))
  const queries = [interview, link, investments, rentals]
  return <>
    <Text>{t('evidenceReview.intro')}</Text>
    <Text>{t('evidenceReview.note')}</Text>
    {queries.some(q => q.isError) && <Text>{t('evidenceReview.partial')}</Text>}
    <PersonReview {...review} answers={answers} person="A" />
    {link.isSuccess && !link.isFetching && link.data.data.filingType === 'zusammen' && !link.data.data.personBHasOwnAccount && !link.data.data.personBConsentPending && <PersonReview {...review} answers={answers} person="B" />}
    {interview.data && <InterviewReview {...review} answers={answers} />}
    {capital?.certificates?.length ? capital.certificates.map(bank => {
      const doc = docs.find(d => d.id === bank.receiptId && !d.duplicateOf && d.kind === 'Steuerbescheinigung' &&
        d.assignment.kind === 'zugeordnet' && d.assignment.taxYear === year)
      return <View key={bank.name}>
        <Text>{bank.name} · {bank.inhaber === 'gemeinsam' ? t('evidenceReview.both') : bank.inhaber} · {formatEuroCents(bank.kapitalertraege)}</Text>
        <Text>{t('evidenceReview.register')}</Text>
        {doc ? <>
          <Text>{doc.fileName} · {t('evidenceReview.check')}</Text>
          {doc.hasFile && <Button variant="leise" onPress={() => review.preview(doc)}>{t('evidenceReview.open')}</Button>}
        </> : <Text>{t('evidenceReview.missing')} · {t('banks.linkReceipt')}</Text>}
      </View>
    }) : capital && <SourceRow {...review} expected={incomes.includes('Kapital')} kind="Steuerbescheinigung" label={t('evidenceReview.bank') + ' · ' + (capital.inhaber === 'gemeinsam' ? t('evidenceReview.both') : capital.inhaber ?? 'A')}
      person={capital.inhaber === 'gemeinsam' ? undefined : capital.inhaber ?? 'A'} screen="kapital" field="kapitalertraege" amount={entered(capital.kapitalertraege)} />}
    {incomes.includes('Vermietung') && rentals.data?.data.properties.length === 0 &&
      <Text>{t('evidenceReview.rent')} · {t('evidenceReview.blank')}</Text>}
    {rentals.data?.data.properties.map((p, index) => <SourceRow key={p.id} {...review} label={t('evidenceReview.rent') + ' · ' + (p.strasse || index + 1)}
      screen="vermietung" field="mieteinnahmen" instance={p.id} amount={entered(p.mieteinnahmen)} />)}
    {pending.map(doc => <View key={doc.id}>
      <Text>{t('evidenceReview.toReview')} · {doc.fileName}</Text>
      <Button variant="leise" testID={'evidence-focus-' + doc.id} onPress={() => review.focus(doc)}>{t('evidenceReview.focus')}</Button>
    </View>)}
    {prior.map(doc => <Text key={doc.id}>{t('evidenceReview.prev')} · {doc.holders.join(' ')} {doc.fileName}</Text>)}
  </>
}

export function EvidenceReview({ year, preview, focus }: Omit<Review, 'docs'>) {
  const [open, setOpen] = useState(false)
  const { t } = useTranslation(APP_NS)
  const inbox = useReceiptInbox({ enabled: open })
  return <>
    <Button variant="leise" testID="review-evidence" onPress={() => setOpen(!open)}>
      {open ? t('evidenceReview.collapse') : t('evidenceReview.title', { year })}
    </Button>
    {open && <Card>
      {inbox.isError ? <Text>{t('evidenceReview.partial')}</Text> :
        inbox.isFetching || !inbox.data ? <Text>{t('evidenceReview.loading')}</Text> :
        inbox.hasNextPage ? <Button onPress={() => void inbox.fetchNextPage()}>{t('evidenceReview.more')}</Button> :
        <YearReview year={year} docs={inbox.data.pages.flatMap(p => p.items)} preview={preview} focus={doc => { setOpen(false); focus(doc) }} />}
    </Card>}
  </>
}
