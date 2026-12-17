import { PRINT_CORRECTIONS } from '../shared/MissingForPrintout'
import { useState } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, Card, useBreakpoint, useTheme } from '@steuereule/ui'
import {
  apiErrorStatus,
  isApiError,
  NetworkError,
  usePrintoutControllerCheckout,
  usePrintoutControllerCheck,
  useUnlockControllerStatus,
} from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { useApiFailureMessage } from '../../net/apiFailure'
import { isRunningTaxYear } from '../../config/taxYear'
import { makePrivacyStyles } from '../privacy/styles'
import { ErrorState, LoadingState } from '../shared/ScreenState'
import { BetaNotice } from '../shared/BetaNotice'
import { LegalLinks } from '../legal/LegalLinks'
import { GlassFormPreview } from './GlassFormPreview'
import { printoutMaskFor, type Mask } from '../../navigation/masks'
import { loadPrintout, loadPrintoutSummary } from './printoutDownload'
import { StepUpInline } from '../../auth/StepUpInline'
import { classifyApiFailure } from '../../net/apiFailure'
import { checkoutRefusalOf, priceText, usePaymentConfirmation } from '../shared/usePaymentConfirmation'
import { StorePurchaseNotice } from '../shared/StorePurchaseNotice'
import { useStorePurchase } from '../../lib/native/useStorePurchase'
import { Bullet } from '../shared/Glyphs'
import { BackButton } from '../shared/BackButton'

export interface PrintoutScreenProps {
  readonly year: number
  readonly payment?: 'erfolg' | 'abbruch'
  readonly onBack: () => void
  /** Opens the mask a missing or inspected value lives on; the host shows it and comes back here. */
  readonly onOpenMask: (mask: Mask, person?: 'B', field?: string) => void
  readonly onConfirm: () => void
  readonly openCheckout?: (url: string) => void
}

export function PrintoutScreen({ year, payment, onBack, onOpenMask, onConfirm, openCheckout = (url) => window.location.assign(url) }: PrintoutScreenProps) {
  const bp = useBreakpoint()
  const theme = useTheme()
  const styles = makePrivacyStyles(theme)
  const { t, i18n } = useTranslation(APP_NS)
  const status = useUnlockControllerStatus(year)
  const check = usePrintoutControllerCheck(year)
  const checkout = usePrintoutControllerCheckout()
  const [message, setMessage] = useState<{ kind: 'ok' | 'fehler'; text: string } | null>(null)
  // The printout holds the whole return, so a stale session first confirms itself (audit 2026-12-02); then the download repeats.
  const [stepUpFor, setStepUpFor] = useState<'vordrucke' | 'bearbeitbar' | 'zusammenfassung' | null>(null)
  const [loading, setLoading] = useState(false)
  const failureMessage = useApiFailureMessage()
  const unlocked = status.data === undefined ? undefined : status.data.data.status === 'freigeschaltet'
  const { phase, recheck } = usePaymentConfirmation({ outcome: payment, unlocked, refetch: status.refetch })
  // In the app the store sells the unlock and shows its own price (ADR-0122 rule 7); the web keeps Stripe.
  const store = useStorePurchase(year, 'standard')

  if (isRunningTaxYear(year)) {
    // K2: the running year has no official forms yet — name when filing opens, up front.
    return (
      <ErrorState
        bp={bp}
        heading={t('cockpit.laufendesJahr', { jahr: year, abgabeAb: year + 1 })}
        message={t('ausdruck.laufendesJahr')}
        retryLabel={t('ausdruck.back')}
        onRetry={onBack}
      />
    )
  }
  if (status.isPending || check.isPending) return <LoadingState bp={bp} label={t('ausdruck.loading')} />
  if (apiErrorStatus(check.error) === 404) {
    return (
      <ErrorState
        bp={bp}
        heading={t('ausdruck.keineVordrucke.heading', { jahr: year })}
        message={t('ausdruck.keineVordrucke.message')}
        retryLabel={t('ausdruck.back')}
        onRetry={onBack}
      />
    )
  }
  if (status.isError || check.isError) {
    return (
      <ErrorState
        bp={bp}
        heading={t('ausdruck.loadError.heading')}
        message={failureMessage(status.error ?? check.error, { offline: t('ausdruck.loadError.message') })}
        retryLabel={t('ausdruck.loadError.retry')}
        onRetry={() => {
          void status.refetch()
          void check.refetch()
        }}
      />
    )
  }

  const unlock = status.data.data.status
  const price = store.active ? store.price : priceText(status.data.data.price, i18n.language)
  const missing = check.data.data.missing
  const {
    married, riester, kinder, rental, capital, crossBorder,
    annexes, unconfirmed, personBUnconfirmed, tooLong, unprintable, partnerConsentMissing,
    masterDataMissing, locked, personAPrints,
  } = printoutGaps(missing)
  // Which of the children's details are missing; an API that does not name them gets the general hint.
  const childFields = check.data.data.missingChildFields ?? []

  function refused(source: unknown) {
    const refusal = checkoutRefusalOf(source)
    if (refusal === 'already-paid') {
      setMessage({ kind: 'ok', text: t('zahlung.schonBezahlt', { year }) })
      void status.refetch()
    } else if (refusal === 'pending') setMessage({ kind: 'fehler', text: t('zahlung.ausstehend', { year }) })
    // A 429 that names its wait says it (WEB-10); without Retry-After P5's general wait text.
    else if (refusal === 'throttled') setMessage({ kind: 'fehler', text: isApiError(source) && source.retryAfterSeconds !== undefined ? failureMessage(source) : t('zahlung.zuVieleVersuche') })
    else setMessage({ kind: 'fehler', text: failureMessage(source, { unknown: t('ausdruck.fehler') }) })
  }

  function pay() {
    setMessage(null)
    if (store.active) {
      void store.buy()
      return
    }
    checkout.mutate(
      { jahr: year },
      {
        onSuccess: (response) => openCheckout(response.data.checkoutUrl),
        // P5's refusals (already paid, pending, throttled) first; the rest in the shared wording (WEB-10).
        onError: refused,
      },
    )
  }

  async function download(what: 'vordrucke' | 'bearbeitbar' | 'zusammenfassung' = 'vordrucke') {
    setLoading(true)
    setMessage(null)
    try {
      const result = what === 'zusammenfassung' ? await loadPrintoutSummary(year) : await loadPrintout(year, { editable: what === 'bearbeitbar' })
      if (!result.ok && result.error && classifyApiFailure(result.error).kind === 'step-up') {
        setStepUpFor(what)
        return
      }
      setMessage(result.ok ? { kind: 'ok', text: t('ausdruck.heruntergeladen') } : { kind: 'fehler', text: failureMessage(result.error, { validation: t('ausdruck.fehler'), unknown: t('ausdruck.fehler') }) })
      if (!result.ok && result.status === 422) void check.refetch()
    } catch (error) {
      setMessage({ kind: 'fehler', text: failureMessage(new NetworkError(error)) })
    } finally {
      setLoading(false)
    }
  }

  function retryDownload() {
    if (!stepUpFor) return
    setStepUpFor(null)
    void download(stepUpFor)
  }

  const renderOpenDetails = () => {
    return (
      unlock === 'offen' && !personAPrints ? (
        <View style={{ gap: theme.space.s2 }}>
          <Button onPress={pay} disabled={checkout.isPending || locked || phase === 'confirming' || store.state === 'purchasing' || store.state === 'confirmed'} testID="ausdruck-bezahlen">
            {t(store.active ? 'native.purchase.button' : 'ausdruck.freischalten')}
          </Button>
          {store.active ? <StorePurchaseNotice state={store.state} year={year} /> : null}
          <Text style={styles.hint} testID="ausdruck-preis">
            {price ? t('zahlung.preis', { preis: price, year }) : t('zahlung.preisUnbekannt')}
          </Text>
          <BetaNotice />
          <LegalLinks />
        </View>
      ) : null
    )
  }
  const renderLockedPrintout = () => {
    return (
      locked && !personAPrints ? (
        <Card style={{ marginBottom: theme.space.s4 }}>
          <Text style={styles.sectionTitle}>{t('ausdruck.fehlendTitel')}</Text>
          {masterDataMissing ? <Text style={styles.sectionBody}>{t('ausdruck.fehlendAngaben')}</Text> : null}
          {married ? <Text style={styles.sectionBody}>{t('ausdruck.fehlendEhegatte')}</Text> : null}
          {partnerConsentMissing ? <Text style={styles.sectionBody} testID="ausdruck-zustimmung-person-b">{t('ausdruck.fehlendZustimmungPersonB', { jahr: year })}</Text> : null}
          {missing.filter(code => Object.hasOwn(PRINT_CORRECTIONS, code)).map(code => (
            <Button key={code} variant="ghost" testID={`ausdruck-korrektur-${code}`}
              onPress={() => PRINT_CORRECTIONS[code]!.person === 'B' ? onOpenMask(PRINT_CORRECTIONS[code]!.mask, 'B') : onOpenMask(PRINT_CORRECTIONS[code]!.mask)}>
              {t(`ausdruck.anlagen.${code}`)}
            </Button>
          ))}
          {annexes.map((annex) => annex === 'anlageVAfaNeu' ? (
            <View key={annex}>
              <Text style={styles.sectionBody}>{t('vermietung.afaOffen')}</Text>
              <Button variant="ghost" onPress={() => onOpenMask('vermietung')}>{t('ausdruck.anlagen.anlageVAfaNeu')}</Button>
            </View>
          ) : (
            <Text key={annex} style={styles.sectionBody}>
              {t('ausdruck.anlageNochNicht', { anlage: t(`ausdruck.anlagen.${annex}`) })}
            </Text>
          ))}
          {unconfirmed.length > 0 ? (
            <>
              <Text style={styles.sectionBody}>
                {t('ausdruck.fehlendUnbestaetigt', { anlagen: unconfirmed.map((a) => t(`bestaetigung.anlagen.${a}`)).join(', ') })}
              </Text>
              <Button variant="ghost" onPress={onConfirm} testID="ausdruck-bestaetigung-oeffnen">
                {t('ausdruck.bestaetigungOeffnen')}
              </Button>
            </>
          ) : null}
          {personBUnconfirmed ? <Text style={styles.sectionBody}>{t('ausdruck.fehlendPersonB')}</Text> : null}
          {tooLong.length > 0 ? (
            <Text style={styles.sectionBody} testID="ausdruck-zu-lang">
              {t('ausdruck.fehlendZuLang', { felder: tooLong.map((id) => t(`ausdruck.feldNamen.${id.replace('.', '_')}`, { defaultValue: id })).join(', ') })}
            </Text>
          ) : null}
          {unprintable.length > 0 ? (
            <Text style={styles.sectionBody} testID="ausdruck-nicht-druckbar">
              {t('ausdruck.fehlendNichtDruckbar', { felder: unprintable.map((id) => t(`ausdruck.feldNamen.${id.replace('.', '_')}`, { defaultValue: id })).join(', ') })}
            </Text>
          ) : null}
          {masterDataMissing || married ? (
            <Button variant="ghost" onPress={() => onOpenMask('stammdaten')} testID="ausdruck-angaben-ergaenzen">
              {t('ausdruck.angabenErgaenzen')}
            </Button>
          ) : null}
          {kinder ? (
            <>
              <Text style={styles.sectionBody} testID="ausdruck-kinder-fehlend">
                {childFields.length > 0
                  ? t('ausdruck.fehlendKinderGenau', { felder: childFields.map((field) => t(`ausdruck.kinderFelder.${field}`)).join(', ') })
                  : t('ausdruck.fehlendKinder')}
              </Text>
              <Button variant="ghost" onPress={() => onOpenMask('kind')} testID="ausdruck-kinder-ergaenzen">
                {t('ausdruck.kinderErgaenzen')}
              </Button>
            </>
          ) : null}
          {crossBorder ? (
            <>
              <Text style={styles.sectionBody}>{t('ausdruck.fehlendGrenzgaenger')}</Text>
              <Button variant="ghost" onPress={() => onOpenMask('chLohnausweis')}>
                {t('ausdruck.grenzgaengerErgaenzen')}
              </Button>
            </>
          ) : null}
          {capital ? (
            <>
              <Text style={styles.sectionBody}>{t('ausdruck.fehlendKapital')}</Text>
              <Button variant="ghost" onPress={() => onOpenMask('kapital')}>
                {t('ausdruck.kapitalErgaenzen')}
              </Button>
            </>
          ) : null}
          {rental ? (
            <>
              <Text style={styles.sectionBody}>{t('ausdruck.fehlendVermietung')}</Text>
              <Button variant="ghost" onPress={() => onOpenMask('vermietung')}>
                {t('ausdruck.vermietungErgaenzen')}
              </Button>
            </>
          ) : null}
          {riester ? (
            <>
              <Text style={styles.sectionBody}>{t('ausdruck.fehlendRiester')}</Text>
              <Button variant="ghost" onPress={() => onOpenMask('sonderausgaben')}>
                {t('ausdruck.riesterErgaenzen')}
              </Button>
            </>
          ) : null}
        </Card>
      ) : null
    )
  }
  return (
    <ScrollView contentContainerStyle={bp === 's' ? styles.screen : styles.wideScreen} testID="screen-container">
      <View style={styles.appbar}>
        <BackButton accessibilityLabel={t('ausdruck.back')} onPress={onBack} testID="ausdruck-zurueck" />
        <Text style={styles.appbarTitle}>{t('ausdruck.title', { jahr: year })}</Text>
      </View>
      <Text style={styles.sectionBody}>{t('ausdruck.intro')}</Text>

      <GlassFormPreview year={year} onInspectField={(screen, field, person) => onOpenMask(printoutMaskFor(screen, field), person === 'B' ? 'B' : undefined, field)} />

      {personAPrints ? (
        <Card style={{ marginBottom: theme.space.s4 }} testID="ausdruck-person-a-druckt">
          <Text style={styles.sectionTitle}>{t('ausdruckPersonB.titel')}</Text>
          <Text style={styles.sectionBody}>{t('ausdruckPersonB.text')}</Text>
          <Button variant="ghost" onPress={onConfirm} testID="ausdruck-person-b-bestaetigen">
            {t('ausdruckPersonB.bestaetigen')}
          </Button>
        </Card>
      ) : null}
      {renderLockedPrintout()}

      {phase === 'cancelled' ? (
        <Text style={styles.hint} accessibilityLiveRegion="polite" testID="zahlung-abgebrochen">
          {t('zahlung.abgebrochen')}
        </Text>
      ) : null}
      {phase === 'paid' ? (
        <Text style={styles.successNote} accessibilityLiveRegion="polite" testID="zahlung-bestaetigt">
          {t('zahlung.bestaetigt', { year })}
        </Text>
      ) : null}
      {phase === 'confirming' ? (
        <Text style={styles.sectionBody} accessibilityLiveRegion="polite" testID="zahlung-wird-bestaetigt">
          {t('zahlung.wirdBestaetigt')}
        </Text>
      ) : null}
      {phase === 'timeout' ? (
        <View style={{ gap: theme.space.s3 }}>
          <Text style={styles.sectionBody} accessibilityLiveRegion="polite" testID="zahlung-zeit-ueberschritten">
            {t('zahlung.zeitUeberschritten', { year })}
          </Text>
          <Button variant="ghost" onPress={recheck} testID="zahlung-erneut-pruefen">
            {t('zahlung.erneutPruefen')}
          </Button>
        </View>
      ) : null}

      {unlock === 'nicht-verfuegbar' ? <Text style={styles.sectionBody}>{t('ausdruck.nichtVerfuegbar')}</Text> : null}

      {renderOpenDetails()}

      {unlock === 'freigeschaltet' ? <PrintoutDownloads disabled={loading || locked} download={download} /> : null}

      {stepUpFor ? <StepUpInline testID="ausdruck-stepup" onConfirmed={retryDownload} onCancel={() => setStepUpFor(null)} /> : null}
      {message ? (
        <Text style={message.kind === 'ok' ? styles.successNote : styles.errorNote} accessibilityLiveRegion="polite" {...(message.kind === 'fehler' ? { accessibilityRole: 'alert' as const } : {})}>
          {message.text}
        </Text>
      ) : null}

      <View style={{ marginTop: theme.space.s5 }}>
        <Text style={styles.sectionTitle}>{t('ausdruck.hinweiseTitel')}</Text>
        {(t('ausdruck.hinweise', { returnObjects: true }) as string[]).map((notice) => (
          <Bullet key={notice} style={styles.sectionBody}>
            {notice}
          </Bullet>
        ))}
        <Text style={styles.hint}>{t('ausdruck.hinweisEdaten')}</Text>
      </View>
    </ScrollView>
  )
}

function printoutGaps(missing: readonly string[]) {
  const married = missing.includes('ehegatte')
  const riester = missing.includes('riester')
  const kinder = missing.includes('kinder')
  const rental = missing.includes('vermietung')
  const capital = missing.includes('kapital')
  const crossBorder = missing.includes('grenzgaenger')
  const annexes = missing.filter((key) => key.startsWith('anlage') && !Object.hasOwn(PRINT_CORRECTIONS, key))
  const unconfirmed = missing.filter((key) => key.startsWith('unbestaetigt.') && key !== 'unbestaetigt.personB').map((key) => key.slice('unbestaetigt.'.length))
  const personBUnconfirmed = missing.includes('unbestaetigt.personB')
  // Values too long for their box at the 10 pt the forms require (ADR-0085): named, to be shortened.
  const tooLong = missing.filter((key) => key.startsWith('zuLang.')).map((key) => key.slice('zuLang.'.length))
  // Characters the official form cannot print (outside its font's character set, e.g. „Ł“ or an emoji): named, to be replaced.
  const unprintable = missing.filter((key) => key.startsWith('nichtDruckbar.')).map((key) => key.slice('nichtDruckbar.'.length))
  // Decision 3: Person B (own account) has not agreed to this joint year; nothing of B may be read or printed.
  const partnerConsentMissing = missing.includes('personB.zustimmung')
  const ownWay = new Set([...Object.keys(PRINT_CORRECTIONS), 'ehegatte', 'riester', 'kinder', 'vermietung', 'kapital', 'grenzgaenger', 'personADruckt', 'personB.zustimmung'])
  const masterDataMissing = missing.some((key) => !ownWay.has(key) && !key.startsWith('anlage') && !key.startsWith('unbestaetigt.') && !key.startsWith('zuLang.') && !key.startsWith('nichtDruckbar.'))
  const locked = missing.length > 0
  // ADR-0054: Person B of a joint return never prints or pays; Person A does (WEB-15).
  const personAPrints = missing.includes('personADruckt')
  return {
    married, riester, kinder, rental, capital, crossBorder,
    annexes, unconfirmed, personBUnconfirmed, tooLong, unprintable, partnerConsentMissing,
    masterDataMissing, locked, personAPrints,
  }
}

function PrintoutDownloads({ disabled, download }: {
  readonly disabled: boolean
  readonly download: (what?: 'vordrucke' | 'bearbeitbar' | 'zusammenfassung') => Promise<void>
}) {
  const theme = useTheme()
  const styles = makePrivacyStyles(theme)
  const { t } = useTranslation(APP_NS)
  return (
    <View style={{ gap: theme.space.s3 }}>
      <Button onPress={() => void download()} disabled={disabled} testID="ausdruck-herunterladen">
        {t('ausdruck.herunterladen')}
      </Button>
      <View>
        <Button variant="ghost" onPress={() => void download('bearbeitbar')} disabled={disabled} testID="ausdruck-herunterladen-bearbeitbar">
          {t('ausdruck.herunterladenBearbeitbar')}
        </Button>
        <Text style={styles.hint}>{t('ausdruck.bearbeitbarHinweis')}</Text>
      </View>
      <View>
        <Button variant="ghost" onPress={() => void download('zusammenfassung')} disabled={disabled} testID="ausdruck-herunterladen-zusammenfassung">
          {t('ausdruck.herunterladenZusammenfassung')}
        </Button>
        <Text style={styles.hint}>{t('ausdruck.zusammenfassungHinweis')}</Text>
      </View>
    </View>
  )
}
