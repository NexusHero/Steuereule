import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, Feld, Input, useTheme } from '@steuereule/ui'
import {
  useBusinessControllerAddBusiness,
  useBusinessControllerBank,
  useBusinessControllerBook,
  useBusinessControllerBusinesses,
  useBusinessControllerClosing,
  useBusinessControllerProfile,
  useBusinessControllerVat,
  useLinkControllerGet,
} from '@steuereule/api-client'
import { Choice } from './Choice'
import { isRunningTaxYear } from '../../config/taxYear'
import { APP_NS } from '../../i18n/resources'
import { BusinessFrame, BusinessQueryState, Figure, Note, ProblemNote, Section } from './BusinessFrame'
import { personParams, plainCents, plainEuro, problemOf, signedEuro, type ApiProblem, type Person } from './businessKit'
import { StrokeIcon } from '../../icons/StrokeIcon'
import { attempt, queryProblem, useRefreshBusiness, useSingleFlight } from './useBusiness'
import type { BusinessPage, BusinessPageProps } from './BusinessScreen'
import { PrepaymentHint } from '../shared/PrepaymentHint'

interface Facts {
  readonly gewerbe: boolean
  readonly euer: boolean
}

interface LinkSpec {
  readonly page: BusinessPage
  readonly show: (facts: Facts) => boolean
}

const always = (): boolean => true

/**
 * The pages by when a person needs them: the running work first, then what the year comes to, then what
 * describes the business, then the way to the Finanzamt.
 */
const GROUPS: readonly { readonly id: 'laufend' | 'steuern' | 'betrieb' | 'abgabe'; readonly links: readonly LinkSpec[] }[] = [
  {
    id: 'laufend',
    links: [
      { page: 'buch', show: always },
      { page: 'erfassung', show: (f) => f.euer },
      { page: 'bank', show: always },
    ],
  },
  {
    id: 'steuern',
    links: [
      { page: 'abschluss', show: always },
      { page: 'umsatzsteuer', show: always },
      { page: 'voranmeldungen', show: always },
      { page: 'est-vorauszahlungen', show: always },
      { page: 'gewerbesteuer', show: (f) => f.gewerbe },
      { page: 'verluste', show: always },
    ],
  },
  {
    id: 'betrieb',
    links: [
      { page: 'profil', show: always },
      { page: 'anlagen', show: always },
      { page: 'firmenwagen', show: always },
      { page: 'lohn', show: always },
      { page: 'sondertarife', show: always },
    ],
  },
  {
    id: 'abgabe',
    links: [
      { page: 'elster', show: always },
      { page: 'export', show: always },
      { page: 'freischalten', show: always },
    ],
  },
]

/** The area's first screen: the year's figures, what is open, and the pages in four groups with their own figure beside them. */
export function BusinessHome({
  taxYear,
  person,
  business = 1,
  onBack,
  onOpenPage,
  onChangePerson,
  onChangeBusiness,
}: BusinessPageProps & { readonly onChangePerson?: (person: Person) => void; readonly onChangeBusiness?: (business: number) => void }) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const params = personParams(person, business)
  const profile = useBusinessControllerProfile(taxYear, params)
  const book = useBusinessControllerBook(taxYear, params, { query: { enabled: profile.isSuccess } })
  const closing = useBusinessControllerClosing(taxYear, params, { query: { enabled: profile.isSuccess, retry: false } })
  const bank = useBusinessControllerBank(taxYear, params, { query: { enabled: profile.isSuccess } })
  // What the year's Umsatzsteuer comes to stands beside its page; a failed read leaves the row without a figure.
  const vat = useBusinessControllerVat(taxYear, params, { query: { enabled: profile.isSuccess, retry: false } })
  const { household, couple, partnerName } = useBusinessHousehold(taxYear, onChangePerson !== undefined)
  // Several businesses of one person (ADR-0101 §22): a Freiberuf beside a Gewerbe, two Gewerbebetriebe.
  const businesses = useBusinessControllerBusinesses(taxYear, personParams(person), { query: { enabled: onChangeBusiness !== undefined && profile.isSuccess } })
  const add = useBusinessControllerAddBusiness()
  const refresh = useRefreshBusiness(taxYear)
  const [newName, setNewName] = useState<string | null>(null)
  const [addProblem, setAddProblem] = useState<ApiProblem | null>(null)
  const flight = useSingleFlight()
  const problem = queryProblem(profile)
  const title = tr('business.titel', { year: taxYear })

  if (profile.isPending || problem !== null || profile.data === undefined) {
    return (
      <BusinessFrame title={title} onBack={onBack}>
        <BusinessQueryState pending={profile.isPending} problem={problem} onRetry={() => void profile.refetch()} />
      </BusinessFrame>
    )
  }

  const p = profile.data.data
  const entries = book.data?.data ?? null
  const openBank = bank.data?.data.filter((x) => x.status === 'offen').length ?? 0
  const brokenChain = entries !== null && !entries.integrity.ok
  const kind = p.confirmedKind === null ? tr('business.status.nichtBestaetigt') : tr(`business.art.${p.confirmedKind}`)
  const mode = p.mode === 'euer' ? tr('business.modus.euer') : tr('business.modus.bilanz')

  const openTasks = () => {
    const tasks: { readonly key: string; readonly text: string; readonly page: BusinessPage; readonly tone?: 'error' }[] = []
    if (brokenChain) tasks.push({ key: 'kette', text: tr('business.offen.kette'), page: 'buch', tone: 'error' })
    if (p.confirmedKind === null) tasks.push({ key: 'art', text: tr('business.offen.art'), page: 'profil' })
    if (entries !== null && entries.entries.length === 0) tasks.push({ key: 'buchungen', text: tr('business.offen.keineBuchungen'), page: p.mode === 'euer' ? 'erfassung' : 'buch' })
    if (openBank > 0) tasks.push({ key: 'bank', text: tr('business.offen.bank', { count: openBank }), page: 'bank' })
    return tasks
  }
  const open = openTasks()

  // The one number of the area: the year's profit (or loss) as the book stands, in euros.
  const closed = closing.data?.data ?? null
  // NC-16: a link to a business that is not in the person's list (`?betrieb=99`) opens no phantom profile.
  const knownBusinesses = businesses.data?.data
  const unknownBusiness = business > 1 && knownBusinesses !== undefined && !knownBusinesses.some((b) => b.business === business)
  if (unknownBusiness && onChangeBusiness) {
    return (
      <BusinessFrame title={title} onBack={onBack} testID="selbststaendig-uebersicht">
        <Note tone="error" testID="business-betrieb-unbekannt">
          {tr('business.betriebe.unbekannt', { nummer: business })}
        </Note>
        <Button onPress={() => onChangeBusiness(1)} testID="business-betrieb-zum-ersten">
          {tr('business.betriebe.zumErsten')}
        </Button>
      </BusinessFrame>
    )
  }
  const bookProfit = () => {
    return closed === null ? null : closed.euer !== null ? closed.euer.profit.profitEur : closed.bilanz !== null ? closed.bilanz.incomeStatement.profit / 100 : null
  }
  const profitEur = bookProfit()
  const facts: Facts = { gewerbe: p.confirmedKind !== 'freiberuf', euer: p.mode === 'euer' }
  const vatBalance = p.smallBusiness || vat.data === undefined ? null : vat.data.data.result.balanceEur
  const groupTitle = { laufend: tr('business.gruppe.laufend'), steuern: tr('business.gruppe.steuern'), betrieb: tr('business.gruppe.betrieb'), abgabe: tr('business.gruppe.abgabe') }
  /** The figure a page's row carries, where the overview already knows it. */
  const figureOf = (page: BusinessPage): string | null => {
    if (page === 'buch') return entries === null ? null : tr('business.status.buchungen', { count: entries.entries.length })
    if (page === 'bank') return openBank > 0 ? tr('business.link.bankOffen', { count: openBank }) : null
    if (page === 'abschluss') return profitEur === null ? null : signedEuro(profitEur)
    if (page === 'umsatzsteuer') return vatBalance === null ? null : `${vatBalance < 0 ? tr('business.ust.erstattung') : tr('business.ust.nachzahlung')} ${plainEuro(Math.abs(vatBalance))}`
    return null
  }
  const renderBookSummary = () => {
    return (
      <Section>
        <Text style={{ ...t.type.small, color: t.color.tinte2 }} testID="business-status">
          {tr('business.status.zeile', { art: kind, modus: mode, konten: p.chart })}
        </Text>
        {profitEur !== null ? (
          <Text style={{ ...t.type.figureStrong, color: t.color.tinte, fontVariant: ['tabular-nums'] }} testID="business-gewinn">
            {profitEur < 0 ? tr('business.status.verlust', { betrag: plainEuro(Math.abs(profitEur)) }) : tr('business.status.gewinn', { betrag: plainEuro(profitEur) })}
          </Text>
        ) : null}
        {closed?.euer ? (
          <View style={{ marginTop: t.space.s2 }} testID="business-zahlen">
            <Figure label={tr('business.erfassung.einnahmen')} value={plainCents(closed.euer.totals.einnahmen)} />
            <Figure label={tr('business.erfassung.ausgaben')} value={plainCents(closed.euer.totals.ausgaben)} />
          </View>
        ) : null}
        {entries === null && !book.isError ? <Text style={{ ...t.type.small, color: t.color.tinte2 }}>{tr('business.status.buchLaedt')}</Text> : null}
        {book.isError ? <ProblemNote problem={problemOf(book.error)} testID="business-buch-fehler" /> : null}
        {bank.isError ? <ProblemNote problem={problemOf(bank.error)} testID="business-bank-fehler" /> : null}
      </Section>
    )
  }
  const renderBusinessPicker = () => {
    return (
      onChangeBusiness ? (
        <View style={{ marginBottom: t.space.s4 }} testID="business-betriebe">
          <Text style={{ ...t.type.small, color: t.color.tinte2, marginBottom: t.space.s1 }}>{tr('business.betriebe.titel')}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.s2 }}>
            {(knownBusinesses ?? [{ business: 1, name: p.name, kind: p.confirmedKind, mode: p.mode }]).map((b) => (
              <Choice key={b.business} selected={b.business === business} onPress={() => onChangeBusiness(b.business)} testID={`business-betrieb-${b.business}`}>
                {b.name?.trim() || tr('business.betriebe.ohneName', { nummer: b.business })}
              </Choice>
            ))}
            {newName === null ? (
              <Choice selected={false} onPress={() => setNewName('')} testID="business-betrieb-neu">
                {tr('business.betriebe.neu')}
              </Choice>
            ) : null}
          </View>
          {/* NC-17: a failed list says so; the further businesses are not silently gone. */}
          {businesses.isError ? (
            <>
              <ProblemNote problem={problemOf(businesses.error)} testID="business-betriebe-fehler" />
              <Button variant="ghost" onPress={() => void businesses.refetch()} testID="business-betriebe-erneut">
                {tr('apiFehler.retry')}
              </Button>
            </>
          ) : null}
          {newName !== null ? (
            <View style={{ gap: t.space.s2, marginTop: t.space.s3 }}>
              <Feld label={tr('business.betriebe.name')}>
                <Input value={newName} onChange={setNewName} accessibilityLabel={tr('business.betriebe.name')} testID="business-betrieb-name" />
              </Feld>
              <Button
                disabled={newName.trim() === '' || flight.busy}
                onPress={() =>
                  void flight.run(async () => {
                    setAddProblem(null)
                    const outcome = await attempt(() => add.mutateAsync({ jahr: taxYear, data: { name: newName.trim() }, ...(person === 'B' ? { params: { person: 'B' } } : {}) }))
                    if (!outcome.ok) return setAddProblem(outcome.problem)
                    setNewName(null)
                    refresh()
                    const created = outcome.response.data as { readonly business?: number } | undefined
                    if (created?.business !== undefined) onChangeBusiness(created.business)
                  })
                }
                testID="business-betrieb-anlegen"
              >
                {tr('business.betriebe.anlegen')}
              </Button>
              <ProblemNote problem={addProblem} />
            </View>
          ) : null}
        </View>
      ) : null
    )
  }
  return (
    <BusinessFrame title={title} onBack={onBack} testID="selbststaendig-uebersicht">
      {onChangePerson && household.isError ? <ProblemNote problem={problemOf(household.error)} testID="business-person-fehler" /> : null}
      {couple && onChangePerson ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.s2, marginBottom: t.space.s3 }} testID="business-person">
          <Choice selected={person === 'A'} onPress={() => onChangePerson('A')} testID="business-person-A">
            {tr('business.person.A')}
          </Choice>
          <Choice selected={person === 'B'} onPress={() => onChangePerson('B')} testID="business-person-B">
            {partnerName ?? tr('business.person.B')}
          </Choice>
        </View>
      ) : null}
      {renderBusinessPicker()}
      {renderBookSummary()}

      {/* § 37 Abs. 3 EStG: a profit that falls or rises is the usual reason to adjust the prepayments (#652). */}
      {isRunningTaxYear(taxYear) ? <PrepaymentHint taxYear={taxYear} invite onOpen={() => onOpenPage('est-vorauszahlungen')} testID="business-vorauszahlungen-hinweis" /> : null}

      {/* Nothing open is one quiet line; what is open is a short list above the pages. */}
      <View style={{ marginBottom: t.space.s4 }} testID="business-offen">
        {open.length === 0 ? <Note>{tr('business.offen.nichts')}</Note> : <Text style={{ ...t.type.label, color: t.color.tinte2 }}>{tr('business.offen.titel')}</Text>}
        {open.map((item) => (
          <Pressable key={item.key} accessibilityRole="button" onPress={() => onOpenPage(item.page)} style={{ minHeight: 44, justifyContent: 'center' }} testID={`business-offen-${item.key}`}>
            <Text style={{ ...t.type.body, color: item.tone === 'error' ? t.color.fehler : t.color.tinte, textDecorationLine: 'underline' }}>{item.text}</Text>
          </Pressable>
        ))}
      </View>

      {GROUPS.map((group) => {
        const links = group.links.filter((link) => link.show(facts))
        return (
          <View key={group.id} style={{ marginBottom: t.space.s4 }} testID={`business-gruppe-${group.id}`}>
            <Text style={{ ...t.type.label, color: t.color.tinte2, marginBottom: t.space.s1 }} accessibilityRole="header" aria-level={2}>
              {groupTitle[group.id]}
            </Text>
            <View style={{ borderTopWidth: 1, borderTopColor: t.color.linieWeich }}>
              {links.map((link) => {
                const figure = figureOf(link.page)
                return (
                  <Pressable
                    key={link.page}
                    accessibilityRole="link"
                    onPress={() => onOpenPage(link.page)}
                    style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: t.space.s3, borderBottomWidth: 1, borderBottomColor: t.color.linieWeich }}
                    testID={`business-link-${link.page}`}
                  >
                    <Text style={{ ...t.type.body, color: t.color.tinte, flex: 1 }}>{tr(`business.seite.${link.page}`)}</Text>
                    {figure !== null ? (
                      <Text style={{ ...t.type.small, color: t.color.tinte2, fontVariant: ['tabular-nums'] }} testID={`business-link-${link.page}-zahl`}>
                        {figure}
                      </Text>
                    ) : null}
                    <StrokeIcon name="chevronRight" size={16} color={t.color.tinte2} />
                  </Pressable>
                )
              })}
            </View>
          </View>
        )
      })}
    </BusinessFrame>
  )
}

function useBusinessHousehold(taxYear: number, canChangePerson: boolean) {
  // A joint return keeps one business per spouse (`?person=`): the switch exists only for such a couple.
  const household = useLinkControllerGet(taxYear, { query: { enabled: canChangePerson } })
  const couple = household.data !== undefined && household.data.data.filingType === 'zusammen' && !household.data.data.personBHasOwnAccount
  const partnerName = household.data?.data.personB?.firstName?.trim() || null
  return { household, couple, partnerName }
}
