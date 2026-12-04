import { useState } from 'react'
import { Text, View, type TextStyle, type ViewStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, useTheme, type UiTheme } from '@steuereule/ui'
import { APP_NS } from '../../i18n/resources'
import { useApiFailureMessage } from '../../net/apiFailure'
import { loadPrintout, type PrintoutResult } from './printoutDownload'

/**
 * The secondary way to the official Vordrucke in the app (ADR-0122 rule 9): next to the viewer that shows the form with
 * its fields to tap, the filled forms as a PDF through the system (the share sheet opens it in any PDF app).
 */
export function NativeFormShare({ year }: { readonly year: number }) {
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
    <View style={styles.col} testID="formular-pdf-karte">
        <Text style={styles.body}>{tr('native.formViewer.intro')}</Text>
        <Button variant="ghost" onPress={() => void open()} disabled={state.kind === 'opening'} testID="formular-pdf-oeffnen">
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
  )
}

function makeStyles(t: UiTheme) {
  const col: ViewStyle = { gap: t.space.s3 }
  const body: TextStyle = { ...t.type.body, color: t.color.tinte }
  const error: TextStyle = { ...t.type.small, color: t.color.fehler }
  return { col, body, error }
}
