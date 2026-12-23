import { useState } from 'react'
import { ScrollView, View, Text, type ViewStyle, type TextStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, Card, Input, Pill, useTheme, useBreakpoint, type UiTheme } from '@steuereule/ui'
import { AVERAGE_HEALTH_ADDITIONAL_RATE, formatEuro, formatEuroCents, formatNumber, isWageTaxYear } from '@steuereule/core'
import {
  useTaxClassComparisonControllerGetComparison,
  type TaxClassComparisonControllerGetComparisonParams,
  type TaxClassComparisonDto,
  type TaxClassVariantDto,
  type PartnerMonthDto,
} from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { runningTaxYear } from '../../config/taxYear'
import { LoadingState, ErrorState } from '../shared/ScreenState'
import { useApiFailureMessage } from '../../net/apiFailure'
import { parseGermanAmount } from '../../forms/germanNumber'
import { BackButton, BackButtonSpacer } from '../shared/BackButton'

export interface TaxClassComparisonScreenProps {
  readonly onBack?: () => void
  /** Opens the interview entry „steuerklassen“, so the current combination is recorded. */
  readonly onAnswerTaxClasses?: () => void
  readonly taxYear?: number
}

/**
 * The tax class calculator for a married couple (#651): what each partner keeps a month in III/V, V/III, IV/IV and
 * IV/IV with factor, against one annual tax. Every figure comes from the core through the API; the screen only shows.
 */
export function TaxClassComparisonScreen({ onBack, onAnswerTaxClasses, taxYear = runningTaxYear() }: TaxClassComparisonScreenProps) {
  const bp = useBreakpoint()
  const t = useTheme()
  const styles = makeStyles(t)
  const { t: tr } = useTranslation(APP_NS)
  const failureMessage = useApiFailureMessage()

  // null = untouched: the server's own figure (LStB, coupling) stands; a typed wage replaces it.
  const [typedA, setTypedA] = useState<string | null>(null)
  const [typedB, setTypedB] = useState<string | null>(null)
  const valueA = typedA === null ? null : parseGermanAmount(typedA)
  const valueB = typedB === null ? null : parseGermanAmount(typedB)
  const invalidA = typedA !== null && typedA.trim() !== '' && valueA === null
  const invalidB = typedB !== null && typedB.trim() !== '' && valueB === null

  const params: TaxClassComparisonControllerGetComparisonParams = {
    ...(valueA === null ? {} : { bruttoA: valueA }),
    ...(valueB === null ? {} : { bruttoB: valueB }),
  }
  const query = useTaxClassComparisonControllerGetComparison(taxYear, params, { query: { placeholderData: (previous) => previous } })
  const dto = query.data?.data
  const prefill = dto?.prefill
  const shownA = typedA ?? (prefill?.grossA == null ? '' : formatNumber(prefill.grossA))
  const shownB = typedB ?? (prefill?.grossB == null ? '' : formatNumber(prefill.grossB))

  const renderTaxClasses = () => {
    return (
      dto?.kind === 'nicht-moeglich' ? null : (
        <View style={styles.inputs}>
          <WageInput
            label={tr('steuerklassenRechner.bruttoA')}
            value={shownA}
            onChange={setTypedA}
            invalid={invalidA}
            testID="brutto-a"
            sourceNote={typedA === null && prefill?.grossA != null ? tr('steuerklassenRechner.ausLstb') : null}
          />
          <WageInput
            label={tr('steuerklassenRechner.bruttoB')}
            value={shownB}
            onChange={setTypedB}
            invalid={invalidB}
            testID="brutto-b"
            sourceNote={typedB === null && prefill?.grossB != null ? tr('steuerklassenRechner.ausKopplung') : null}
          />
          {dto?.consentMissing ? (
            <Text style={styles.notice} testID="zustimmung-fehlt">
              {tr('steuerklassenRechner.zustimmungFehlt', { jahr: taxYear })}
            </Text>
          ) : null}
        </View>
      )
    )
  }
  return (
    <ScrollView contentContainerStyle={bp === 's' ? styles.screen : styles.wideScreen} testID="screen-container">
      <View style={styles.headerRow}>
        {onBack ? <BackButton accessibilityLabel={tr('steuerklassenRechner.back')} onPress={onBack} /> : <BackButtonSpacer />}
      </View>
      <Text style={styles.heading} accessibilityRole="header">
        {tr('steuerklassenRechner.heading', { jahr: taxYear })}
      </Text>
      <Text style={styles.intro} testID="zeitpunkt-hinweis">
        {tr('steuerklassenRechner.intro')}
      </Text>

      {renderTaxClasses()}

      {query.isPending ? <LoadingState bp={bp} label={tr('steuerklassenRechner.loading')} /> : null}
      {query.isError ? (
        <ErrorState
          bp={bp}
          heading={tr('steuerklassenRechner.loadError.heading')}
          message={failureMessage(query.error, { offline: tr('steuerklassenRechner.loadError.message'), server: tr('steuerklassenRechner.loadError.message') })}
          retryLabel={tr('steuerklassenRechner.loadError.retry')}
          onRetry={() => void query.refetch()}
        />
      ) : null}
      {dto ? <Result dto={dto} taxYear={taxYear} /> : null}

      {dto?.kind === 'vergleich' && dto.current == null && onAnswerTaxClasses ? (
        <Button variant="ghost" onPress={onAnswerTaxClasses} style={styles.cta} testID="steuerklassen-angeben">
          {tr('steuerklassenRechner.angeben')}
        </Button>
      ) : null}
    </ScrollView>
  )
}

function WageInput({
  label,
  value,
  onChange,
  invalid,
  testID,
  sourceNote,
}: {
  readonly label: string
  readonly value: string
  readonly onChange: (text: string) => void
  readonly invalid: boolean
  readonly testID: string
  readonly sourceNote: string | null
}) {
  const t = useTheme()
  const styles = makeStyles(t)
  const { t: tr } = useTranslation(APP_NS)
  return (
    <View style={styles.inputBlock}>
      <Text style={styles.label}>{label}</Text>
      <Input type="numeric" mono value={value} onChange={onChange} placeholder={tr('steuerklassenRechner.placeholder')} testID={testID} accessibilityLabel={label} />
      {sourceNote ? <Text style={styles.meta}>{sourceNote}</Text> : null}
      {invalid ? (
        <Text style={styles.notice} accessibilityRole="alert" testID={`${testID}-ungueltig`}>
          {tr('steuerklassenRechner.ungueltig')}
        </Text>
      ) : null}
    </View>
  )
}

function Result({ dto, taxYear }: { readonly dto: TaxClassComparisonDto; readonly taxYear: number }) {
  const t = useTheme()
  const styles = makeStyles(t)
  const { t: tr } = useTranslation(APP_NS)

  if (dto.kind === 'nicht-moeglich') {
    const years = (dto.supportedYears ?? []).join(` ${tr('steuerklassenRechner.und')} `)
    const text = dto.reason === 'jahr-ohne-pap' ? tr('steuerklassenRechner.jahrOhnePap', { jahr: taxYear, jahre: years }) : tr('steuerklassenRechner.nichtVerheiratet')
    return (
      <Text style={styles.statement} testID="nicht-moeglich">
        {text}
      </Text>
    )
  }
  if (dto.kind === 'offen' || !dto.annualTax || !dto.variants) {
    return <Text style={styles.notice}>{tr('steuerklassenRechner.offen')}</Text>
  }

  const rate = isWageTaxYear(taxYear) ? AVERAGE_HEALTH_ADDITIONAL_RATE[taxYear] : null
  return (
    <View style={styles.resultBlock}>
      <Card>
        <Text style={styles.numberLabel}>{tr('steuerklassenRechner.jahressteuer')}</Text>
        <Text style={styles.number} testID="jahressteuer">
          {formatEuro(dto.annualTax.total)}
        </Text>
        <Text style={styles.meta}>{tr('steuerklassenRechner.jahressteuerHinweis')}</Text>
      </Card>

      {dto.variants.map((variant) => (
        <Variant key={variant.combination} variant={variant} current={dto.current === variant.combination} />
      ))}

      <Text style={styles.notice} testID="lohnersatz-hinweis">
        {tr('steuerklassenRechner.lohnersatz')}
      </Text>
      <Text style={styles.meta}>{tr('steuerklassenRechner.annahmen', { satz: rate === null ? '–' : formatNumber(rate) })}</Text>
      <Text style={styles.meta}>{tr('steuerklassenRechner.wechsel')}</Text>
    </View>
  )
}

function Variant({ variant, current }: { readonly variant: TaxClassVariantDto; readonly current: boolean }) {
  const t = useTheme()
  const styles = makeStyles(t)
  const { t: tr } = useTranslation(APP_NS)
  const label = tr(`steuerklassenRechner.kombination.${variant.combination}`)
  return (
    <Card style={styles.variant} testID={`variante-${variant.combination}`}>
      <View style={styles.variantHead}>
        <Text style={styles.variantTitle} accessibilityRole="header">
          {label}
        </Text>
        {current ? (
          <Pill testID="variante-aktuell">{tr('steuerklassenRechner.aktuell')}</Pill>
        ) : null}
      </View>
      {!variant.available ? (
        <Text style={styles.notice}>{tr('steuerklassenRechner.keinFaktor')}</Text>
      ) : (
        <>
          <NetRow who={tr('steuerklassenRechner.du')} month={variant.partnerA} />
          <NetRow who={tr('steuerklassenRechner.partner')} month={variant.partnerB} />
          <View style={styles.row}>
            <Text style={styles.rowLabel}>{tr('steuerklassenRechner.einbehalten')}</Text>
            <Text style={styles.rowValue}>{formatEuroCents(variant.withheldPerYear)}</Text>
          </View>
          <View style={styles.row}>
            <Text style={styles.rowLabel}>{tr('steuerklassenRechner.mitErklaerung')}</Text>
            <Text style={styles.rowValue}>
              {variant.settlement > 0
                ? tr('steuerklassenRechner.nachzahlung', { betrag: formatEuroCents(variant.settlement) })
                : variant.settlement < 0
                  ? tr('steuerklassenRechner.erstattung', { betrag: formatEuroCents(-variant.settlement) })
                  : tr('steuerklassenRechner.ausgeglichen')}
            </Text>
          </View>
          {variant.filingMandatory ? (
            <Text style={styles.duty} testID="pflichtveranlagung">
              {tr('steuerklassenRechner.pflicht')}
            </Text>
          ) : null}
        </>
      )}
    </Card>
  )
}

function NetRow({ who, month }: { readonly who: string; readonly month: PartnerMonthDto }) {
  const t = useTheme()
  const styles = makeStyles(t)
  const { t: tr } = useTranslation(APP_NS)
  const klass = month.factor === null ? String(month.taxClass) : `${String(month.taxClass)} · ${tr('steuerklassenRechner.faktor', { faktor: formatNumber(month.factor) })}`
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{tr('steuerklassenRechner.nettoZeile', { wer: who, klasse: klass })}</Text>
      <Text style={styles.rowValue}>{month.net === null ? tr('steuerklassenRechner.nettoOffen') : formatEuroCents(month.net)}</Text>
    </View>
  )
}

function makeStyles(t: UiTheme) {
  const screen: ViewStyle = t.layout.overview.narrow
  const wideScreen: ViewStyle = t.layout.overview.wide
  const headerRow: ViewStyle = { flexDirection: 'row', alignItems: 'center', marginBottom: t.space.s4 }
  const heading: TextStyle = { ...t.type.title, color: t.color.tinte, marginBottom: t.space.s3 }
  const intro: TextStyle = { ...t.type.body, color: t.color.tinte, marginBottom: t.space.s4 }
  const inputs: ViewStyle = { gap: t.space.s3 }
  const inputBlock: ViewStyle = { marginTop: t.space.s2 }
  const label: TextStyle = { ...t.type.label, color: t.color.tinte, marginBottom: t.space.s2 }
  const meta: TextStyle = { ...t.type.meta, color: t.color.tinte2, marginTop: t.space.s2 }
  const notice: TextStyle = { ...t.type.small, color: t.color.tinte2, marginTop: t.space.s3 }
  const resultBlock: ViewStyle = { marginTop: t.space.s5, gap: t.space.s3 }
  const statement: TextStyle = { ...t.type.subhead, color: t.color.tinte, marginTop: t.space.s4 }
  const numberLabel: TextStyle = { ...t.type.meta, color: t.color.tinte2, textTransform: 'uppercase', letterSpacing: 0.08 * t.size.xs, marginBottom: t.space.s1 }
  const number: TextStyle = { ...t.type.headline, color: t.color.tinte, fontVariant: ['tabular-nums'] }
  const variant: ViewStyle = { gap: t.space.s2 }
  const variantHead: ViewStyle = { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: t.space.s2 }
  const variantTitle: TextStyle = { ...t.type.subhead, color: t.color.tinte }
  const row: ViewStyle = { flexDirection: 'row', justifyContent: 'space-between', gap: t.space.s3 }
  const rowLabel: TextStyle = { ...t.type.small, color: t.color.tinte2, flexShrink: 1 }
  const rowValue: TextStyle = { ...t.type.small, color: t.color.tinte, fontVariant: ['tabular-nums'], textAlign: 'right' }
  const duty: TextStyle = { ...t.type.small, color: t.color.tinte, marginTop: t.space.s1 }
  const cta: ViewStyle = { marginTop: t.space.s5 }
  return { screen, wideScreen, headerRow, heading, intro, inputs, inputBlock, label, meta, notice, resultBlock, statement, numberLabel, number, variant, variantHead, variantTitle, row, rowLabel, rowValue, duty, cta }
}
