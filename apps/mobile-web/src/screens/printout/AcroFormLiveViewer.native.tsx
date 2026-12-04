import { useState } from 'react'
import { Text, View, type TextStyle, type ViewStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, Card, useTheme, type UiTheme } from '@steuereule/ui'
import { APP_NS } from '../../i18n/resources'
import { useApiFailureMessage } from '../../net/apiFailure'
import { loadPrintout, type PrintoutResult } from './printoutDownload'
import type { AcroFormViewerProps } from './AcroFormLiveViewer'

export type { AcroAnnotationBox, AcroFormPdfLoader } from './useAcroFormTemplate'
export type { AcroFormViewerProps }

/**
 * The official Vordrucke in the native app (ADR-0122 rule 9). The web draws the PDF with pdf.js on a canvas and
 * overlays tappable fields; the app has no canvas, so it hands the filled forms over as a PDF through the system
 * (the share sheet opens it in any PDF app). The field-by-field view and the expert-mode editing stay on the web
 * for now, and the screen says so instead of showing an empty frame.
 */
export function AcroFormLiveViewer({ year }: AcroFormViewerProps) {
  const t = useTheme()
  const styles = makeStyles(t)
  const { t: tr } = useTranslation(APP_NS)
  const failureMessage = useApiFailureMessage()
  const [state, setState] = useState<{ readonly kind: 'idle' | 'opening' } | { readonly kind: 'failed'; readonly result: PrintoutResult }>({ kind: 'idle' })

  async function open() {
    setState({ kind: 'opening' })
    try {
      const result = await loadPrintout(year)
      setState(result.ok ? { kind: 'idle' } : { kind: 'failed', result })
    } catch {
      setState({ kind: 'failed', result: { ok: false, status: 0 } })
    }
  }

  return (
    <Card style={styles.card} testID="formular-pdf-karte">
      <View style={styles.col}>
        <Text style={styles.body}>{tr('native.formViewer.intro')}</Text>
        <Button onPress={() => void open()} disabled={state.kind === 'opening'} testID="formular-pdf-oeffnen">
          {tr(state.kind === 'opening' ? 'native.formViewer.opening' : 'native.formViewer.open')}
        </Button>
        {state.kind === 'failed' ? (
          <Text style={styles.error} accessibilityRole="alert" testID="formular-pdf-fehler">
            {state.result.missing !== undefined
              ? tr('native.formViewer.missing')
              : state.result.error !== undefined
                ? failureMessage(state.result.error)
                : tr('native.formViewer.failed')}
          </Text>
        ) : null}
      </View>
    </Card>
  )
}

function makeStyles(t: UiTheme) {
  const card: ViewStyle = { padding: t.space.s4 }
  const col: ViewStyle = { gap: t.space.s3 }
  const body: TextStyle = { ...t.type.body, color: t.color.tinte }
  const error: TextStyle = { ...t.type.small, color: t.color.fehler }
  return { card, col, body, error }
}
