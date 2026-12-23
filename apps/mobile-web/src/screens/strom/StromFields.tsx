import { useEffect, useState } from 'react'
import { View, Text, type TextStyle, type ViewStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, Input, Option, useTheme, type UiTheme } from '@steuereule/ui'
import { useStromOptions } from './stromOptions'
import { interviewOptionIcon } from '../interview/optionIcons'
import { QUESTIONS, isValidAnswer, formatEuro, isBusinessJob, type Answers, type EntryStepId } from '@steuereule/core'
import { APP_NS } from '../../i18n/resources'
import { GlossaryHint } from '../shared/GlossaryHint'
import { wageInputText } from '../../forms/germanNumber'
import { interviewNumber, roundedInterviewAmount } from '../../forms/interviewNumber'
import { RiesterIncomeSuggestion } from '../shared/RiesterIncomeSuggestion'
import { MaskLessonHint } from '../shared/MaskLessonHint'

export interface FieldCopy {
  readonly question: (id: EntryStepId) => string
  readonly option: (id: EntryStepId, value: string) => string
  /** A notice (gate) shown in place of a question; its text. */
  readonly notice: (id: EntryStepId) => readonly string[]
  /** A line of help under the question; empty for none. */
  readonly help?: (id: EntryStepId) => string
}

export interface StromFieldsProps {
  readonly steps: readonly EntryStepId[]
  readonly focusAmount?: boolean
  readonly draft: Answers
  readonly onChange: (id: EntryStepId, value: string) => void
  readonly copy: FieldCopy
  /** testID prefix of options and inputs — kept from the screens these pages replace. */
  readonly idPrefix: 'interview' | 'katalog'
  /** Last year's amounts the user may take over with a tap (#452). */
  readonly prior?: { readonly year: number; readonly answers: Answers; readonly steps: ReadonlySet<EntryStepId> }
  /** Fields left empty although the page wants them, after a press on Weiter. */
  readonly missing?: ReadonlySet<EntryStepId>
  /** The year of the page: a lesson from last year's Bescheid shows at its field (ADR-0098 §8). */
  readonly taxYear?: number
}

/** One page, many fields: every question of a Strom page in order, with notices in place. */
export function StromFields({ steps, focusAmount = false, draft, onChange, copy, idPrefix, prior, missing, taxYear }: StromFieldsProps) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const { selfEmployment } = useStromOptions()
  const styles = makeStyles(t)
  useEffect(() => {
    const first = missing?.values().next().value
    if (!first || typeof document === 'undefined') return
    const label = document.getElementById('strom-label-' + first)
    if (!label) return
    label.tabIndex = -1
    label.focus({ preventScroll: true })
    label.scrollIntoView?.({ block: 'center' })
  }, [missing])
  return (
    <View>
      {steps.map((id) => {
        const decl = QUESTIONS[id]
        if (decl.kind === 'gate') {
          return (
            <View key={id} style={styles.notice} testID={`strom-hinweis-${id}`}>
              {copy.notice(id).map((line) => (
                <Text key={line} style={styles.noticeText}>
                  {line}
                </Text>
              ))}
            </View>
          )
        }
        const isMissing = missing?.has(id) === true && !String(draft[id] ?? '').trim()
        return (
          <View key={id} style={styles.field} testID={`strom-feld-${id}`}>
            <Text style={styles.label} nativeID={`strom-label-${id}`}>
              {copy.question(id)}
            </Text>
            {isMissing && decl.form.kind === 'enum' ? (
              <Text style={styles.missing} accessibilityLiveRegion="polite" testID={`strom-fehlt-${id}`}>
                {tr('strom.antwortFehlt')}
              </Text>
            ) : null}
            {copy.help !== undefined && copy.help(id) !== '' ? <Text style={styles.help}>{copy.help(id)}</Text> : null}
            <GlossaryHint stepId={id} />
            {decl.form.kind === 'enum' ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: t.space.s3 }}>
                {decl.form.values.filter((value) => id !== 'partner-job' || selfEmployment || !isBusinessJob(value)).map((value) => (
                  <View key={value} style={{ flexGrow: 1, flexBasis: 240, minWidth: 0 }}>
                    <Option style={{ flexGrow: 1, maxWidth: '100%' }} selected={draft[id] === value} onPress={() => onChange(id, value)} icon={interviewOptionIcon(id, value, draft[id] === value)} testID={`${idPrefix}-option-${id}-${value}`}>
                      {copy.option(id, value)}
                    </Option>
                  </View>
                ))}
              </View>
            ) : (
              <AmountField id={id} autoFocus={focusAmount && id === steps[0]} missing={isMissing} value={draft[id]} onChange={(v) => onChange(id, v)} label={copy.question(id)} idPrefix={idPrefix} prior={prior} />
            )}
            {/* The Strom's topic pages answer Person A's interview; B's answers come from the catalogue's chip. */}
            {id === 'riester-einnahmen-vorjahr' && taxYear !== undefined && draft[id] === undefined ? (
              <RiesterIncomeSuggestion wageYear={taxYear - 1} person="A" onTake={(value) => onChange(id, String(value))} />
            ) : null}
            {taxYear !== undefined && decl.form.kind !== 'enum' ? <MaskLessonHint taxYear={taxYear} screen="interview" field={id} /> : null}
          </View>
        )
      })}
    </View>
  )
}

function AmountField({
  id,
  autoFocus,
  missing,
  value,
  onChange,
  label,
  idPrefix,
  prior,
}: {
  readonly id: EntryStepId
  readonly autoFocus: boolean
  readonly missing: boolean
  readonly value: string | undefined
  readonly onChange: (value: string) => void
  readonly label: string
  readonly idPrefix: 'interview' | 'katalog'
  readonly prior?: StromFieldsProps['prior']
}) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const styles = makeStyles(t)
  const later = value === 'spaeter'
  const [typed, setTyped] = useState<string | null>(null)
  const [rounded, setRounded] = useState<number | null>(null)
  const form = QUESTIONS[id].form
  const amount = form.kind !== 'enum' && form.money
  const [invalid, setInvalid] = useState(false)
  const priorRaw = prior?.steps.has(id) === true ? prior.answers[id] : undefined
  const priorValue = priorRaw !== undefined && isValidAnswer(id, priorRaw) && Number(priorRaw) > 0 ? Number(priorRaw) : null
  return (
    <View>
      {priorValue !== null && prior !== undefined && value === undefined ? (
        <Button variant="leise" onPress={() => onChange(String(priorValue))} style={styles.prior} testID={`wie-vorjahr-${id}`}>
          {tr('vorjahr.betrag', { year: prior.year, amount: formatEuro(priorValue) })}
        </Button>
      ) : null}
      <Input
        autoFocus={autoFocus}
        type={amount ? 'decimal' : 'numeric'}
        mono
        value={later ? '' : (typed ?? wageInputText(value))}
        onChange={(next) => {
          // Keep the typed text until blur. Only whole-euro fields show a rounding hint.
          setTyped(next)
          setInvalid(false)
          const parsed = interviewNumber(id, next)
          setRounded(roundedInterviewAmount(next, parsed))
          onChange(typeof parsed === 'number' ? String(parsed) : '')
        }}
        onBlur={() => {
          if (typed && interviewNumber(id, typed) === 'unreadable') setInvalid(true)
          else setTyped(null)
        }}
        placeholder={later ? tr('strom.spaeterMarkiert') : tr('katalog.amountPlaceholder')}
        accessibilityLabel={amount ? `${label} (${tr('katalog.amountEinheit')})` : label}
        testID={`${idPrefix}-input-${id}`}
      />
      {rounded !== null && !later ? (
        <Text style={styles.help} accessibilityLiveRegion="polite">{tr('katalog.rounded', { amount: formatEuro(rounded) })}</Text>
      ) : null}
      {invalid || missing ? (
        <Text style={styles.missing} accessibilityLiveRegion="polite" testID={`strom-fehlt-${id}`}>
          {tr(invalid ? (amount ? 'betrag.unlesbar' : 'arbeitstage.zahlUnlesbar') : 'strom.fehlt')}
        </Text>
      ) : null}
    </View>
  )
}

function makeStyles(t: UiTheme) {
  const field: ViewStyle = { marginBottom: t.space.s5 }
  const label: TextStyle = { ...t.type.bodyStrong, color: t.color.tinte, marginBottom: t.space.s2 }
  const notice: ViewStyle = { borderWidth: 1, borderColor: t.color.linie, borderRadius: t.radius.s, padding: t.space.s3, marginBottom: t.space.s4 }
  const noticeText: TextStyle = { ...t.type.small, color: t.color.tinte, marginBottom: t.space.s1 }
  const missing: TextStyle = { ...t.type.small, color: t.color.warn, marginTop: t.space.s1 }
  const prior: ViewStyle = { marginBottom: t.space.s2 }
  const help: TextStyle = { ...t.type.small, color: t.color.tinte2, marginBottom: t.space.s2 }
  return { field, label, notice, noticeText, missing, prior, help }
}
