import { useEffect, useRef, useState } from 'react'
import { Image, Pressable, Text, TextInput, View, type TextStyle, type ViewInstance, type ViewStyle } from 'react-native'
import type { LiveFormDto, LiveFormInstanceDto } from '@steuereule/api-client'
import type { Screen } from '@steuereule/core'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { Card, Chip, useTheme, type UiTheme, controlLine } from '@steuereule/ui'
import { APP_NS } from '../../i18n/resources'
import { useApiFailureMessage } from '../../net/apiFailure'
import { maskTargetForAcroField } from '../../documents/formLineMapping'
import { acroEditSpec, type AcroEditSpec, type AcroInstanceContext, type AcroSaveOutcome, type EditableAcroField } from './acroFieldEditing'
import type { SaveAcroField } from './useAcroFieldSaver'
import { DEFAULT_ACRO_FORM_LOADER, useAcroFormTemplate, type AcroFormPdfLoader } from './useAcroFormTemplate'
import { usePdfPage } from './usePdfPage'
import type { GlassFormRow } from './glassFormTypes'
import { OFFICIAL_VORDRUCKE } from '../../documents/officialFormNames'
import { AcroReceiptComparison } from './AcroReceiptComparison'
import { NativeFormShare } from './NativeFormShare'

export type PreviewPositions = Map<number, { id: string; page: number; scale: number | null }>

/** Route state for a return to the PDF. No amounts, names, drafts or record identifiers. */
export interface FormPosition {
  readonly page: number | undefined
  readonly scale: number | undefined
  readonly remember: (form: string, page: number, scale: number) => void
}

export interface AcroFormViewerProps {
  readonly fieldOrigin?: ((screen: Screen, field: string, person: 'A' | 'B', instance: string | null) => string) | undefined
  readonly position?: FormPosition | undefined
  readonly positions?: PreviewPositions
  readonly year: number
  readonly supplementalRows?: readonly GlassFormRow[]
  readonly initialForm?: string | undefined
  /** What the printout prints, per Vordruck and copy (`GET ausdruck/werte`). */
  readonly liveForms: readonly LiveFormDto[]
  readonly highlightedFieldId?: string | undefined
  readonly onInspectField?: ((screen: Screen, field?: string, person?: 'A' | 'B') => void) | undefined
  /** Present only in expert mode; writes a directly editable field (see acroFieldEditing.ts) back to the return. */
  readonly onSaveAcroField?: SaveAcroField | undefined
}

export type { AcroAnnotationBox, AcroFormPdfLoader } from './useAcroFormTemplate'

/**
 * The official Vordruck with the values the printout prints. The template comes from the query cache
 * (`useAcroFormTemplate`, once per year and form), the page is opened and drawn by `usePdfPage`; this
 * component holds the view state: form, copy, page, zoom, the focused field and the expert-mode drafts.
 */
export function AcroFormLiveViewer(props: AcroFormViewerProps & { readonly loader?: AcroFormPdfLoader | undefined }) {
  const { year, onSaveAcroField, onInspectField } = props
  const viewer = useAcroViewer(props)
  const {
    t, styles, selectedForm, zoom,
    setZoom, fitToWidth, setFitToWidth, focusedField, draftValues, setDraftValues,
    savingField, feedback, tr, failureMessage, canvasHostRef, pageNumber,
    numPages, pageSize, annotations, image, error, loading,
    retry, activeFormMeta, copies, copy, additions, liveValues,
    filledCountOnForm, selectedFieldMeta, focusedSpec, canEdit, storedText,
    commit, feedbackText,
  } = viewer

  const renderToolbar = () => {
    return (
      <>
        <View style={styles.toolbar}>
          <View style={styles.titleColumn}>
            <Text style={styles.title}>{tr('ausdruck.acroViewer.titel', { vordruck: activeFormMeta.title })}</Text>
            <Text style={styles.subtitle}>
              {loading ? tr('ausdruck.acroViewer.laedt') : tr('ausdruck.acroViewer.seitenInfo', {
                seite: pageNumber,
                seiten: numPages,
                felder: annotations.length,
                befuellt: filledCountOnForm,
                hinweis: onSaveAcroField ? tr('ausdruck.acroViewer.hinweisDirekteingabe') : tr('ausdruck.acroViewer.hinweisMaske'),
              })}
            </Text>
          </View>
          <View style={styles.controlsRow}>
            <Pressable
              accessibilityRole="button"
              disabled={pageNumber <= 1}
              onPress={() => viewer.moveTo(selectedForm, pageNumber - 1)}
              style={[styles.controlBtn, pageNumber <= 1 ? styles.controlBtnDisabled : null]}
            >
              <Text style={styles.controlBtnText}>{tr('ausdruck.acroViewer.seiteZurueck')}</Text>
            </Pressable>
            <Text style={styles.pageIndicator}>{`${pageNumber} / ${numPages}`}</Text>
            <Pressable
              accessibilityRole="button"
              disabled={pageNumber >= numPages}
              onPress={() => viewer.moveTo(selectedForm, pageNumber + 1)}
              style={[styles.controlBtn, pageNumber >= numPages ? styles.controlBtnDisabled : null]}
            >
              <Text style={styles.controlBtnText}>{tr('ausdruck.acroViewer.seiteWeiter')}</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setFitToWidth(false)
                setZoom((z) => (z >= 1.75 ? 1.0 : Number((z + 0.25).toFixed(2))))
              }}
              style={styles.controlBtn}
            >
              <Text style={styles.controlBtnText}>{`Zoom ${Math.round(zoom * 100)} %`}</Text>
            </Pressable>
          </View>
        </View>

        <View style={styles.formChipsRow}>
          {OFFICIAL_VORDRUCKE.map((form) => (
            <Chip
              key={form.id}
              active={selectedForm === form.id}
              onPress={() => viewer.moveTo(form.id, 1, 0)}
            >
              {form.short}
            </Chip>
          ))}
        </View>

        {copies.length > 1 ? (
          <View style={styles.formChipsRow} testID="acro-copies">
            {copies.map((instance, index) => (
              <Chip key={instance.entityId ?? `${instance.person ?? 'x'}-${index}`} active={copy === instance} onPress={() => viewer.moveTo(selectedForm, pageNumber, index)}>
                {copyLabel(instance, index, tr)}
              </Chip>
            ))}
          </View>
        ) : null}

        {selectedForm === 'anlage-n' && additions.length > 0 ? (
          <View style={{ gap: t.space.s1 }} testID="acro-supplement">
            <Text style={styles.inspectorTitle}>{tr('formular.ergaenzendeWerte')}</Text>
            {additions.map((row) => (
              <Pressable key={row.id} disabled={!onInspectField} accessibilityRole={onInspectField ? 'button' : 'text'}
                style={{ minHeight: 44, justifyContent: 'center' }}
                onPress={() => onInspectField?.(row.screen, row.field, row.person === 'B' ? 'B' : 'A')}>
                <Text style={styles.inspectorValue}>{row.label} · {row.value}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
      </>
    )
  }
  function renderFeedback(fieldId: string) {
    return (
      <>
        {feedback?.field === fieldId && (feedback.outcome.kind === 'saved' || feedback.outcome.kind === 'cleared') ? (
          <>
            <Text style={styles.inspectorValue} testID="acro-change">
              {feedback.origin ? feedback.origin + ' · ' : ''}{feedback.before || '–'} → {feedback.after || '–'}
            </Text>
            {canEdit(fieldId) && draftValues[fieldId] === undefined ? (
              <Pressable accessibilityRole="button" testID="acro-restore" style={styles.jumpButton}
                onPress={() => setDraftValues(prev => ({ ...prev, [fieldId]: feedback.before }))}>
                <Text style={styles.jumpButtonText}>{tr('ausdruck.direkteingabe.wiederherstellen')}</Text>
              </Pressable>
            ) : null}
            {draftValues[fieldId] === feedback.before ? (
              <Text style={styles.inspectorValue} accessibilityLiveRegion="polite" testID="acro-restore-review">
                {tr('ausdruck.direkteingabe.bestaetigen')}
              </Text>
            ) : null}
          </>
        ) : null}
        {feedback && feedback.field === fieldId ? (
          <Text
            accessibilityLiveRegion="polite"
            testID="acro-save-feedback"
            style={feedback.outcome.kind === 'failed' || feedback.outcome.kind === 'invalid' ? styles.errorText : styles.inspectorValue}
          >
            {feedbackText(feedback.outcome)}
          </Text>
        ) : null}
      </>
    )
  }

  const renderInspector = () => {
    return (
      selectedFieldMeta && focusedField ? (
        <View style={styles.inspectorBar}>
          <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 240 }}>
            <Text style={styles.inspectorTitle}>
              {tr('ausdruck.acroViewer.aktivesFeld', { label: selectedFieldMeta.label })}
            </Text>
            <Text style={styles.inspectorValue}>
              {savingField === focusedField
                ? tr('ausdruck.direkteingabe.speichert')
                : liveValues[focusedField] !== undefined
                  ? tr('ausdruck.acroViewer.eingetragen', { wert: liveValues[focusedField] === true ? tr('ausdruck.acroViewer.angekreuzt') : String(liveValues[focusedField]) })
                  : tr('ausdruck.acroViewer.leer')}
            </Text>
            {onSaveAcroField && focusedSpec?.kind === 'derived' ? (
              <Text style={styles.inspectorValue} testID="acro-derived-hint">
                {tr('ausdruck.direkteingabe.berechnet', { sources: focusedSpec.sources.map((source) => tr(source)).join(', ') })}
              </Text>
            ) : null}
            {onSaveAcroField && focusedSpec === null ? (
              <Text style={styles.inspectorValue}>{tr('ausdruck.direkteingabe.nurMaske')}</Text>
            ) : null}
            {renderFeedback(focusedField)}
            {focusedSpec?.kind === 'direct' && canEdit(focusedField) ? (
              <AcroReceiptComparison key={[year, focusedField, focusedSpec.person].join(':')}
                year={year} spec={focusedSpec} saved={storedText(focusedField)} draft={draftValues[focusedField]}
                onReview={value => setDraftValues(prev => ({ ...prev, [focusedField]: value }))} />
            ) : null}
          </View>
          {canEdit(focusedField) && isEditable(focusedSpec) ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: t.space.s2 }}>
              <TextInput
                accessibilityLabel={tr('ausdruck.direkteingabe.eingabeLabel', { label: selectedFieldMeta.label })}
                value={draftValues[focusedField] ?? storedText(focusedField)}
                placeholder={
                  focusedSpec.kind === 'direct'
                    ? tr('ausdruck.direkteingabe.platzhalter', { unit: focusedSpec.unit === 'CHF' ? tr('ausdruck.acroViewer.franken') : tr('ausdruck.acroViewer.euro') })
                    : tr('ausdruck.direkteingabe.platzhalterText')
                }
                inputMode={focusedSpec.kind === 'direct' ? 'decimal' : focusedSpec.rule === 'text' ? 'text' : 'numeric'}
                editable={savingField !== focusedField}
                onChangeText={(next) => setDraftValues((prev) => ({ ...prev, [focusedField]: next }))}
                onSubmitEditing={() => void commit(focusedField)}
                style={{
                  ...t.type.small,
                  color: t.color.tinte,
                  backgroundColor: t.color.karte,
                  borderWidth: 1,
                  borderColor: controlLine(t),
                  borderRadius: t.radius.s,
                  paddingHorizontal: t.space.s2,
                  paddingVertical: 4,
                  minWidth: 150,
                }}
              />
              <Pressable
                accessibilityRole="button"
                disabled={savingField === focusedField || draftValues[focusedField] === undefined}
                onPress={() => void commit(focusedField)}
                style={styles.jumpButton}
              >
                <Text style={styles.jumpButtonText}>{tr('ausdruck.direkteingabe.speichern')}</Text>
              </Pressable>
            </View>
          ) : null}
          {onInspectField ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => onInspectField(selectedFieldMeta.screen, selectedFieldMeta.field, selectedFieldMeta.person ?? copy?.person ?? 'A')}
              style={styles.jumpButton}
            >
              <Text style={styles.jumpButtonText}>{tr('ausdruck.acroViewer.zurMaske')}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null
    )
  }
  return (
    <Card style={styles.card}>
      {renderToolbar()}
      {viewer.pendingMove ? (
        <View style={styles.formChipsRow} testID="acro-pending">
          <Text style={styles.statusText} accessibilityRole="alert">{tr('ausdruck.direkteingabe.ungespeichert')}</Text>
          <Pressable accessibilityRole="button" onPress={viewer.discardMove} style={styles.jumpButton}>
            <Text style={styles.jumpButtonText}>{tr('ausdruck.direkteingabe.verwerfen')}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={viewer.cancelMove} style={styles.jumpButton}>
            <Text style={styles.jumpButtonText}>{tr('ausdruck.direkteingabe.bleiben')}</Text>
          </Pressable>
        </View>
      ) : null}
      {renderInspector()}


      {error !== null ? (
        <View accessibilityRole="alert" testID="acro-vorlage-fehler">
          <Text style={styles.errorText}>
            {`${tr('ausdruck.vorlageLadefehler')} ${failureMessage(error, { 'not-found': tr('ausdruck.vorlageUnbekannt'), unknown: '' })}`.trim()}
          </Text>
          <Pressable accessibilityRole="button" onPress={retry} testID="acro-vorlage-erneut">
            <Text style={styles.errorText}>{tr('apiFehler.retry')}</Text>
          </Pressable>
        </View>
      ) : null}

      {onSaveAcroField ? (
        <View style={styles.legendRow} testID="acro-legend">
          <Text style={[styles.legendItem, styles.legendEditable]}>{tr('formular.legende.editierbar')}</Text>
          <Text style={[styles.legendItem, styles.legendDerived]}>{tr('formular.legende.berechnet')}</Text>
          <Text style={styles.legendItem}>{tr('formular.legende.maske')}</Text>
        </View>
      ) : null}

      <View
        style={styles.sheetScrollWrapper}
        onLayout={(event) => {
          if (!fitToWidth) return
          const available = event.nativeEvent.layout.width - 2 * t.space.s2
          const fitted = Math.round(Math.min(2, Math.max(0.6, available / pageSize.width)) * 20) / 20
          if (Number.isFinite(fitted) && fitted !== zoom) setZoom(fitted)
        }}
      >
        <View
          style={{
            width: Math.floor(pageSize.width * zoom),
            height: Math.floor(pageSize.height * zoom),
            position: 'relative',
            backgroundColor: '#FFFFFF',
            borderWidth: 1,
            borderColor: t.color.linie,
            alignSelf: 'center',
          }}
        >
          <View ref={canvasHostRef} style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }}>
            {image === null ? null : (
              <Image
                source={{ uri: image }}
                resizeMode="stretch"
                accessibilityLabel={tr('ausdruck.acroViewer.seiteBild', { vordruck: activeFormMeta.title, seite: pageNumber })}
                style={{ width: Math.floor(pageSize.width * zoom), height: Math.floor(pageSize.height * zoom) }}
                testID="acro-seite-bild"
              />
            )}
          </View>

          <AcroFields viewer={viewer} actions={props} />
        </View>
      </View>
      <NativeFormShare year={year} />
    </Card>
  )
}

function makeStyles(t: UiTheme) {
  const card: ViewStyle = {
    borderWidth: t.space.kontur,
    borderColor: t.color.linie,
    padding: t.space.s3,
    gap: t.space.s3,
  }
  // A real basis width: with `flex: 1` (basis 0) the row never wraps and the title shrinks to one letter per line.
  const titleColumn: ViewStyle = { flexGrow: 1, flexShrink: 1, flexBasis: 240, minWidth: 0 }
  const toolbar: ViewStyle = {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: t.space.s2,
  }
  const title: TextStyle = {
    ...t.type.cardTitle,
    color: t.color.tinte,
  }
  const subtitle: TextStyle = {
    ...t.type.small,
    color: t.color.tinte2,
    marginTop: 2,
  }
  const controlsRow: ViewStyle = {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.space.s2,
  }
  const controlBtn: ViewStyle = {
    paddingHorizontal: t.space.s2,
    paddingVertical: 4,
    borderRadius: t.radius.s,
    borderWidth: 1,
    borderColor: controlLine(t),
    backgroundColor: t.color.grund,
  }
  const controlBtnDisabled: ViewStyle = {
    opacity: 0.4,
  }
  const controlBtnText: TextStyle = {
    ...t.type.meta,
    color: t.color.tinte,
    fontWeight: '700',
  }
  const pageIndicator: TextStyle = {
    ...t.type.meta,
    color: t.color.tinte,
    fontVariant: ['tabular-nums'],
  }
  const formChipsRow: ViewStyle = {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: t.space.s2,
  }
  const inspectorBar: ViewStyle = {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: t.space.s2,
    padding: t.space.s2,
    borderRadius: t.radius.s,
    backgroundColor: t.color.funkeWeich,
    borderWidth: 1,
    borderColor: t.color.linie,
  }
  const inspectorTitle: TextStyle = {
    ...t.type.label,
    color: t.color.tinte,
  }
  const inspectorValue: TextStyle = {
    ...t.type.small,
    color: t.color.tinte2,
  }
  const jumpButton: ViewStyle = {
    paddingHorizontal: t.space.s3,
    paddingVertical: t.space.s2,
    borderRadius: t.radius.pille,
    backgroundColor: t.color.tinte,
  }
  const jumpButtonText: TextStyle = {
    ...t.type.meta,
    color: t.color.grund,
    fontWeight: '700',
  }
  const statusText: TextStyle = {
    ...t.type.small,
    color: t.color.tinte2,
  }
  const errorText: TextStyle = {
    ...t.type.small,
    color: t.color.fehler,
  }
  const legendRow: ViewStyle = { flexDirection: 'row', flexWrap: 'wrap', gap: t.space.s2, marginBottom: t.space.s3 }
  const legendItem: TextStyle = {
    ...t.type.meta,
    color: t.color.tinte2,
    paddingHorizontal: t.space.s2,
    paddingVertical: 2,
    borderRadius: t.radius.s,
    borderWidth: 1,
    borderColor: t.color.linieWeich,
  }
  const legendEditable: TextStyle = { color: t.color.tinte, borderColor: t.color.funkeTinte, borderWidth: 2, backgroundColor: 'rgba(201, 242, 41, 0.22)' }
  const legendDerived: TextStyle = { borderStyle: 'dashed', borderColor: t.color.tinte2, backgroundColor: 'rgba(13, 15, 8, 0.05)' }
  const fieldBadge: TextStyle = { ...t.type.meta, position: 'absolute', left: 3, top: 0, bottom: 0, textAlignVertical: 'center', color: t.color.tinte }
  const sheetScrollWrapper: ViewStyle = {
    overflow: 'scroll',
    paddingVertical: t.space.s2,
  }
  return {
    card,
    toolbar,
    titleColumn,
    title,
    subtitle,
    controlsRow,
    controlBtn,
    controlBtnDisabled,
    controlBtnText,
    pageIndicator,
    formChipsRow,
    inspectorBar,
    inspectorTitle,
    inspectorValue,
    jumpButton,
    jumpButtonText,
    statusText,
    errorText,
    sheetScrollWrapper,
    legendRow,
    legendItem,
    legendEditable,
    legendDerived,
    fieldBadge,
  }
}

function isEditable(spec: AcroEditSpec | null): spec is EditableAcroField {
  return spec !== null && spec.kind !== 'derived'
}

/** Names a printed copy so the user knows whose Anlage they are looking at. */
function copyLabel(instance: LiveFormInstanceDto, index: number, tr: TFunction<typeof APP_NS>): string {
  if (instance.person) return tr('ausdruck.exemplar.person', { person: instance.person })
  const childName = instance.values['anlKind.vorname']
  if (typeof childName === 'string') return tr('ausdruck.exemplar.kind', { name: childName })
  const street = instance.values['anlV.strasse']
  if (typeof street === 'string') return tr('ausdruck.exemplar.objekt', { name: street })
  return tr('ausdruck.exemplar.allgemein', { nummer: index + 1 })
}

function useAcroViewer({
  positions,
  position: routePosition,
  fieldOrigin,
  supplementalRows = [],
  year,
  initialForm,
  liveForms,
  highlightedFieldId,
  onSaveAcroField,
  loader = DEFAULT_ACRO_FORM_LOADER,
}: AcroFormViewerProps & { readonly loader?: AcroFormPdfLoader | undefined }) {
  const t = useTheme()
  const styles = makeStyles(t)
  // The parent owns this in-memory position for as long as the preview remains mounted.
  const [position] = useState(() => initialForm || highlightedFieldId ? undefined : positions?.get(year))
  const initialPage = routePosition?.page ?? 1
  const initialZoom = routePosition?.scale ?? 0
  const savedZoom = initialZoom >= 1 && initialZoom <= 1.75 ? initialZoom : position?.scale
  const knownForm = OFFICIAL_VORDRUCKE.find(f => f.id === initialForm)?.id
  const [selectedForm, setSelectedForm] = useState<string>(() => knownForm ?? position?.id ?? 'est-1-a')
  const [requestedPage, setPageNumber] = useState<number>(() => position?.page ?? (Number.isSafeInteger(initialPage) && initialPage > 0 ? initialPage : 1))
  const [zoom, setZoom] = useState<number>(savedZoom ?? 1.25)
  const [fitToWidth, setFitToWidth] = useState(savedZoom == null)
  useEffect(() => {
    if (!initialForm && !highlightedFieldId) {
      positions?.set(year, { id: selectedForm, page: requestedPage, scale: fitToWidth ? null : zoom })
    }
  }, [initialForm, highlightedFieldId, positions, year, selectedForm, requestedPage, fitToWidth, zoom])
  const lastView = useRef({ selectedForm, requestedPage, scale: fitToWidth ? 0 : zoom })
  useEffect(() => {
    const scale = fitToWidth ? 0 : zoom
    const before = lastView.current
    if (before.selectedForm === selectedForm && before.requestedPage === requestedPage && before.scale === scale) return
    lastView.current = { selectedForm, requestedPage, scale }
    routePosition?.remember(selectedForm, requestedPage, scale)
  }, [selectedForm, requestedPage, zoom, fitToWidth, routePosition])
  const [focusedField, setFocusedField] = useState<string | null>(highlightedFieldId ?? null)
  const [draftValues, setDraftValues] = useState<Record<string, string>>({})
  const [savingField, setSavingField] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<{ readonly field: string; readonly origin?: string | undefined; readonly before: string; readonly after: string; readonly outcome: AcroSaveOutcome } | null>(null)
  const savingRef = useRef(false)
  const [copyIndex, setCopyIndex] = useState(0)
  const { t: tr, i18n } = useTranslation(APP_NS)
  const failureMessage = useApiFailureMessage()
  const canvasHostRef = useRef<ViewInstance | null>(null)
  const template = useAcroFormTemplate(year, selectedForm, loader)
  const { pageNumber, numPages, pageSize, annotations, rendering, image, error: pageError, retry: retryPage } = usePdfPage(
    template.data,
    requestedPage,
    zoom,
    canvasHostRef,
  )
  // A failed template is shown until a retry is on its way, as the page's own failure is.
  const templateError = template.isError && !template.isFetching ? template.error : null
  const error = templateError ?? pageError
  const loading = template.isFetching || rendering
  const retry = () => {
    if (template.isError) void template.refetch()
    else retryPage()
  }

  useEffect(() => {
    if (highlightedFieldId) {
      setFocusedField(highlightedFieldId)
    }
  }, [highlightedFieldId])

  const activeFormMeta = OFFICIAL_VORDRUCKE.find((f) => f.id === selectedForm) ?? OFFICIAL_VORDRUCKE[0]!
  const copies = liveForms.find((form) => form.formular === selectedForm)?.instances ?? []
  const copy = copies[Math.min(copyIndex, Math.max(0, copies.length - 1))]
  const additions = supplementalRows.filter((row) => !copy?.person || (row.person ?? 'A') === copy.person)
  const liveValues: Readonly<Record<string, string | true>> = copy?.values ?? {}
  const copyContext: AcroInstanceContext = { person: copy?.person ?? null, entityId: copy?.entityId ?? null, copies: Math.max(1, copies.length) }
  /** A draft belongs to one copy: switching the copy or the form starts clean. */
  const selectCopy = (index: number) => {
    setFocusedField(null)
    setCopyIndex(index)
    setDraftValues({})
    setFeedback(null)
  }
  type Destination = { form: string; page: number; index: number }
  const [pendingMove, setPendingMove] = useState<Destination | null>(null)
  function navigateTo(target: Destination) {
    setPendingMove(null)
    setSelectedForm(target.form)
    setPageNumber(target.page)
    selectCopy(target.index)
  }
  function moveTo(form: string, page: number, index = copyIndex) {
    if (form === selectedForm && page === pageNumber && index === copyIndex) return
    if (savingRef.current) return
    const dirty = Object.keys(draftValues).find(field => draftValues[field]?.trim() !== storedText(field))
    if (dirty) {
      setFocusedField(dirty)
      setPendingMove({ form, page, index })
    } else navigateTo({ form, page, index })
  }
  const filledCountOnForm = annotations.filter((a) => liveValues[a.fieldName] !== undefined).length
  const selectedFieldMeta = focusedField ? maskTargetForAcroField(focusedField, year, i18n.language) : null
  const focusedSpec = focusedField ? acroEditSpec(focusedField, copyContext) : null
  const canEdit = (fieldId: string): boolean =>
    !(liveValues['anlN.kz111Brutto'] && /^anlN\.kz(?:110|140)(?:#|$)/.test(fieldId)) &&
    onSaveAcroField !== undefined && liveValues[fieldId] !== true && isEditable(acroEditSpec(fieldId, copyContext))
  const storedText = (fieldId: string): string => {
    const stored = liveValues[fieldId]
    return typeof stored === 'string' ? stored : ''
  }
  const dropDraft = (fieldId: string) =>
    setDraftValues((prev) => {
      const { [fieldId]: _dropped, ...rest } = prev
      return rest
    })

  /** One save path for Enter, the button and leaving the inline field; never two saves at once. */
  async function commit(fieldId: string) {
    const draft = draftValues[fieldId]
    if (!onSaveAcroField || draft === undefined || savingRef.current) return
    if (draft.trim() === storedText(fieldId)) {
      dropDraft(fieldId)
      return
    }
    savingRef.current = true
    setSavingField(fieldId)
    setFeedback(null)
    let outcome: AcroSaveOutcome
    try {
      outcome = await onSaveAcroField(fieldId, draft, copyContext)
    } catch {
      outcome = { kind: 'failed' }
    } finally {
      savingRef.current = false
      setSavingField(null)
    }
    // An invalid input stays for correcting; otherwise the stored value is the truth again
    // (the new one after a save, the previous one after a failure).
    if (outcome.kind !== 'invalid') dropDraft(fieldId)
    if (pendingMove && (outcome.kind === 'saved' || outcome.kind === 'cleared')) {
      const remaining = Object.keys(draftValues).find(key => key !== fieldId && draftValues[key]?.trim() !== storedText(key))
      if (remaining) setFocusedField(remaining)
      else navigateTo(pendingMove)
      return
    }
    if (outcome.kind === 'failed') setPendingMove(null)
    const source = maskTargetForAcroField(fieldId, year, i18n.language)
    const origin = source.field && fieldOrigin ? fieldOrigin(source.screen, source.field, source.person ?? copy?.person ?? 'A', copy?.entityId ?? null) : undefined
    setFeedback({ field: fieldId, before: storedText(fieldId), after: draft.trim(), origin, outcome })
  }

  const feedbackText = (outcome: AcroSaveOutcome): string | null => {
    switch (outcome.kind) {
      case 'saved':
        return tr('ausdruck.direkteingabe.gespeichert')
      case 'cleared':
        return tr('ausdruck.direkteingabe.geleert')
      case 'invalid':
        if (outcome.reason === 'decimal') return tr('betrag.unlesbar')
        return tr(`ausdruck.direkteingabe.ungueltig.${outcome.reason}`)
      case 'failed':
        // C-33: a 429 names its wait, a lost session says so; the previous value stays.
        return outcome.error === undefined ? tr('ausdruck.direkteingabe.fehler') : `${tr('ausdruck.direkteingabe.fehler')} ${failureMessage(outcome.error, { unknown: '' })}`.trim()
      case 'not-editable':
        return tr('ausdruck.direkteingabe.nurMaske')
    }
  }

  return {
    year, t, styles, selectedForm, moveTo, pendingMove, zoom,
    discardMove: () => { if (!savingRef.current && pendingMove) navigateTo(pendingMove) },
    cancelMove: () => setPendingMove(null),
    setZoom, fitToWidth, setFitToWidth, focusedField, setFocusedField, draftValues,
    setDraftValues, savingField, feedback, tr, language: i18n.language, failureMessage, canvasHostRef,
    pageNumber, numPages, pageSize, annotations, image, error,
    loading, retry, activeFormMeta, copies, copy, additions,
    liveValues, copyContext, selectCopy, filledCountOnForm, selectedFieldMeta, focusedSpec,
    canEdit, storedText, commit, feedbackText,
  }
}

function AcroFields({ viewer, actions }: { viewer: ReturnType<typeof useAcroViewer>; actions: AcroFormViewerProps }) {
  const { onSaveAcroField, onInspectField } = actions
  const {
    t, styles, zoom, focusedField, setFocusedField, draftValues,
    setDraftValues, savingField, tr, pageSize, annotations, copy,
    liveValues, copyContext, canEdit, commit,
  } = viewer
  return (
    annotations.map((annot) => {
      const [x1, y1, x2, y2] = annot.rect
      const left = Math.min(x1, x2) * zoom
      const width = Math.abs(x2 - x1) * zoom
      const height = Math.abs(y2 - y1) * zoom
      const top = (pageSize.height - Math.max(y1, y2)) * zoom
      const rawVal = draftValues[annot.fieldName] ?? liveValues[annot.fieldName]
      const displayVal = rawVal === true ? '✕' : rawVal ?? '' // adherence-allow: the cross of a ticked box, as on the official form
      const isFilled = rawVal !== undefined && rawVal !== ''
      const isFocused = focusedField === annot.fieldName
      const target = maskTargetForAcroField(annot.fieldName, viewer.year, viewer.language)
      // In expert mode every field shows what it is: editable here, computed, or only in its mask.
      const spec = onSaveAcroField ? acroEditSpec(annot.fieldName, copyContext) : null
      const editableHere = canEdit(annot.fieldName)
      const computed = spec?.kind === 'derived'
      const alignRight = annot.textAlignment === 2
      const alignCenter = annot.textAlignment === 1 || rawVal === true

      const fieldAppearance = () => {
        return {
          paddingLeft: editableHere || computed ? 16 : 2,
          borderWidth: isFocused || editableHere ? 2 : 1,
          borderStyle: computed ? 'dashed' : 'solid',
          borderColor: isFocused || editableHere ? t.color.funkeTinte : computed ? t.color.tinte2 : isFilled ? t.color.tinte : 'rgba(37, 99, 235, 0.35)',
          backgroundColor: isFocused
            ? 'rgba(201, 242, 41, 0.32)'
            : editableHere
              ? 'rgba(201, 242, 41, 0.22)'
              : computed
                ? 'rgba(13, 15, 8, 0.05)'
                : isFilled
                  ? // In expert mode only editable fields carry the Funke tint, so they stand out.
                    onSaveAcroField
                    ? 'rgba(13, 15, 8, 0.03)'
                    : 'rgba(201, 242, 41, 0.14)'
                  : 'rgba(37, 99, 235, 0.04)',
        } as const
      }
      return (
        <Pressable
          key={annot.fieldName}
          accessibilityRole="button"
          accessibilityLabel={`${target.label}${displayVal ? `: ${displayVal}` : ''}${
            copy?.person ? ` · ${tr(`verlauf.person.${copy.person}`)}` : ''}${
            editableHere ? ` · ${tr('formular.legende.editierbar')}` : computed ? ` · ${tr('formular.legende.berechnet')}` : ''
          }`}
          onPress={() => {
            setFocusedField(annot.fieldName)
            // In expert mode a click only selects the field: editable ones open in place, the
            // others show why they are locked; leaving for the mask is the inspector's button.
            if (onInspectField && !onSaveAcroField) {
              onInspectField(target.screen, target.field, target.person ?? copy?.person ?? 'A')
            }
          }}
          style={{
            position: 'absolute',
            left,
            top,
            width: Math.max(12, width),
            height: Math.max(12, height),
            justifyContent: 'center',
            paddingHorizontal: 2,
            // Room for the ✎ / ∑ marker inside the box, so it is never clipped at the page edge.
            ...fieldAppearance(),
          }}
          testID={editableHere ? `acro-field-editable-${annot.fieldName}` : computed ? `acro-field-computed-${annot.fieldName}` : undefined}
        >
          {editableHere || computed ? (
            <Text aria-hidden={true} style={styles.fieldBadge}>
              {editableHere ? '✎' : '∑'}
            </Text>
          ) : null}
          {isFocused && canEdit(annot.fieldName) ? (
            <TextInput
              accessibilityLabel={tr('ausdruck.direkteingabe.inlineLabel', { field: target.label })}
              value={String(displayVal)}
              inputMode={acroEditSpec(annot.fieldName, copyContext)?.kind === 'direct' ? 'decimal' : 'text'}
              editable={savingField !== annot.fieldName}
              onChangeText={(next) => setDraftValues((prev) => ({ ...prev, [annot.fieldName]: next }))}
              onSubmitEditing={() => void commit(annot.fieldName)}
              onBlur={() => void commit(annot.fieldName)}
              style={{
                ...t.type.meta,
                color: '#0D0F08',
                fontWeight: '700',
                padding: 0,
                margin: 0,
                textAlign: alignRight ? 'right' : 'left',
              }}
            />
          ) : (
            <Text
              numberOfLines={1}
              style={{
                ...t.type.meta,
                color: '#0D0F08',
                fontWeight: isFilled ? '700' : '400',
                textAlign: alignCenter ? 'center' : alignRight ? 'right' : 'left',
              }}
            >
              {displayVal}
            </Text>
          )}
        </Pressable>
      )
    })
  )
}
