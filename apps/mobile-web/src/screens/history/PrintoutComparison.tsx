import { AssumptionModels } from '../shared/AssumptionModels'
import { useState } from 'react'
import { Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, Card, useTheme } from '@steuereule/ui'
import { PRODUCT_LIMITS, ASSESSMENT_POSITIONS, centsFromEuro, compareReturns, euroFromCents, formatEuroCents, readComparison, type ComparisonValues } from '@steuereule/core'
import type { AssessmentDiffDto } from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { ReceiptPickerButton } from '../shared/ReceiptPickerButton'
import { SettlementBridge } from './SettlementBridge'
import { SourcePage } from '../shared/SourcePage'
import { usePositionLabel } from '../shared/positionLabels'

interface Props {
  year: number
  filingType: 'einzel' | 'zusammen'
  person?: string | null
  declaredPrepayments?: number | undefined
  diff?: AssessmentDiffDto
}

const columns = ['eule', 'advisor', 'office'] as const
type Column = typeof columns[number]
type Document = { name: string; file: File; values: ComparisonValues }
type Selection = { column: Column; document: Document }

function existing(diff: AssessmentDiffDto | undefined, source: 'declared' | 'assessed'): ComparisonValues {
  const values: ComparisonValues = {}
  for (const row of diff?.groups.flatMap(group => group.rows) ?? []) {
    const field = ASSESSMENT_POSITIONS.find(item => item.id === row.position)
    const value = row[source]
    if (field && value != null) values[field.id === 'anrechnung' ? 'lohnsteuer' : field.id] = { amount: centsFromEuro(value) }
  }
  return values
}

export function PrintoutComparison(props: Props) {
  const [active, setActive] = useState(false)
  const { t: tr } = useTranslation(APP_NS)
  return <>
    <Button variant="leise" testID="compare-open" onPress={() => setActive(!active)}>
      {(active ? tr('paperComparison.close') : tr('paperComparison.open')) + (props.person ? ' · ' + props.person : '')}
    </Button>
    {active ? <CompareDocuments {...props} /> : null}
  </>
}

function CompareDocuments({ year, filingType, diff, person, declaredPrepayments }: Props) {
  const { t: tr } = useTranslation(APP_NS)
  const theme = useTheme()
  const label = usePositionLabel()
  function positionName(field: keyof ComparisonValues) {
    if (field === 'anrechnung') return tr('paperComparison.credits')
    if (field === 'lohnsteuer') return tr('paperComparison.wageTax')
    if (field === 'vorauszahlungen') return tr('paperComparison.advance')
    if (field === 'erstattung') return tr('paperComparison.balance')
    return label(field, field)
  }
  const [files, setFiles] = useState<Partial<Record<Column, Document>>>({})
  const [pending, setPending] = useState<Selection | null>(null)
  const [shown, show] = useState('')
  const [reading, setReading] = useState(false)
  const [error, setError] = useState('')
  const names = { eule: tr('paperComparison.eule'), advisor: tr('paperComparison.advisor'), office: tr('paperComparison.office') }
  const filed = existing(diff, 'declared')
  if (declaredPrepayments !== undefined) filed.vorauszahlungen = { amount: centsFromEuro(declaredPrepayments) }
  const sources = {
    eule: files.eule?.values ?? filed,
    advisor: files.advisor?.values ?? {},
    office: files.office?.values ?? existing(diff, 'assessed'),
  }
  const rows = compareReturns([sources.eule, sources.advisor, sources.office])
  const text = { ...theme.type.body, color: theme.color.tinte }
  const heading = { ...theme.type.body, color: theme.color.tinte, fontWeight: '700' as const }
  async function pick(file: File, column: Column) {
    setError('')
    if (file.size > PRODUCT_LIMITS.receiptFileBytes) return setError(tr('apiFehler.tooLarge'))
    setReading(true)
    try {
      const { extractDocumentTextOnDevice } = await import('../../lib/documentOcr')
      let pages: readonly string[] = []
      let total = 0
      const result = await extractDocumentTextOnDevice(file, { onPages: (read, length) => { pages = read; total = length } })
      if (result.kind === 'xml' || result.einvoice) return setError(tr('paperComparison.failure'))
      if (total > pages.length) return setError(tr('paperComparison.truncated', { count: pages.length, total }))
      const content = pages.length ? pages : [result.text]
      if (column === 'office' && /(?:modellrechnung|entwurf|simulation|vorläufige steuerberechnung)/iu.test(content.join('\n'))) {
        return setError(tr('reconcile.model'))
      }
      const read = readComparison(content, year, filingType, true)
      if (read.kind !== 'ready') return setError({
        year: tr('paperComparison.year', { year }), people: tr('paperComparison.people'),
        empty: tr('paperComparison.empty'), ambiguous: tr('paperComparison.ambiguous'),
      }[read.kind])
      setPending({ column, document: { file, name: file.name, values: read.values } })
    } catch {
      setError(tr('paperComparison.failure'))
    } finally {
      setReading(false)
    }
  }
  return <Card>
    <View style={{ gap: theme.space.s3 }}>
      <Text style={heading}>{filingType === 'zusammen' ? tr('paperComparison.joint') : tr('paperComparison.single')}{person ? ' · ' + tr('paperComparison.person', { person }) : ''}</Text>
      <Text style={text}>{tr('paperComparison.info', { year })}</Text>
      {columns.map(column => <View key={column}>
        <ReceiptPickerButton testID={`compare-${column}`} variant="leise" disabled={reading || !!pending} onFile={file => void pick(file, column)}>
          {tr('paperComparison.choose', { name: names[column] })}
        </ReceiptPickerButton>
        {files[column] ? <Text style={text}>{files[column]?.name}</Text> : null}
      </View>)}
      {reading || error ? <Text accessibilityLiveRegion="polite" style={text}>{reading ? tr('paperComparison.read') : error}</Text> : null}
      {pending ? <>
        <Text style={heading}>{pending.document.name}</Text>
        <Text style={text}>{tr('reconcile.verify')}</Text>
        <Text style={text}>{tr('paperComparison.review', { count: Object.keys(pending.document.values).length })}</Text>
        <Button onPress={() => { show(''); setFiles({ ...files, [pending.column]: pending.document }); setPending(null) }}>
          {tr('paperComparison.confirm', { name: names[pending.column] })}
        </Button>
        <Button variant="leise" onPress={() => setPending(null)}>{tr('paperComparison.cancel')}</Button>
      </> : null}
      {Object.keys(files).length > 0 ? <Button variant="leise" onPress={() => { show(''); setFiles({}); setError(''); setPending(null) }}>{tr('paperComparison.reset')}</Button> : null}
      {rows.length ? <Text style={text}>{tr('paperComparison.signed')}</Text> : null}
      <AssumptionModels year={year} target={sources.office.erstattung?.amount ?? sources.advisor.erstattung?.amount} />
      <SettlementBridge year={year} sources={sources} names={names} label={positionName} />
      {rows.map(({ field, changed }) => <View key={field} testID={`compare-${field}`} style={{ borderTopWidth: 1, borderColor: theme.color.tinte2, paddingTop: theme.space.s2 }}>
        <Text style={heading}>{positionName(field)}{changed ? ' · ' + tr('paperComparison.delta') : ''}</Text>
        {columns.map(column => {
          const value = sources[column][field]
          const local = files[column]
          const key = 'source-' + column + '-' + field
          return <View key={column}><View style={{ flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap' }}>
            <Text style={text}>{names[column]}{value?.page ? ' · ' + tr('paperComparison.page', { page: value.page }) : ''}</Text>
            <Text style={text}>{value ? formatEuroCents(euroFromCents(value.amount)) : tr('paperComparison.missing')}</Text>
          </View>
            {value?.page && local && <>
              <Button variant="ghost" testID={key} onPress={() => show(shown === key ? '' : key)}>
                {(shown === key ? tr('reconcile.close') : tr('reconcile.source')) + ' · ' + names[column]}
              </Button>
              {shown === key && <SourcePage file={local.file} page={value.page} line={value.line} />}
            </>}
          </View>
        })}
      </View>)}
    </View>
  </Card>
}
