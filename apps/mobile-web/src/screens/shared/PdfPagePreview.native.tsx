import { useState } from 'react'
import { Image, PixelRatio, Text, View, type TextStyle, type ViewStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, useTheme, type UiTheme } from '@steuereule/ui'
import { APP_NS } from '../../i18n/resources'
import { pdfEngine } from '../../lib/native/pdfEngine/pdfEngine'
import { usePdfPagePreview } from './usePdfPagePreview'

/** A stored PDF in the app: its pages drawn by the PDF engine (the same pdf.js as the form viewer), one at a time. */
export function PdfPagePreview({ bytes, title }: { readonly bytes: Uint8Array; readonly title: string }) {
  const t = useTheme()
  const styles = makeStyles(t)
  const { t: tr } = useTranslation(APP_NS)
  const [width, setWidth] = useState(0)
  const { state, goTo, retry } = usePdfPagePreview(pdfEngine, bytes, width, Math.min(PixelRatio.get(), 3))

  return (
    <View style={styles.stack} onLayout={(event) => setWidth(Math.floor(event.nativeEvent.layout.width))}>
      {state.status === 'error' ? (
        <View accessibilityRole="alert" style={styles.stack}>
          <Text style={styles.info} testID="receipt-pdf-error">
            {tr('belege.preview.pdfError')}
          </Text>
          <Button variant="ghost" onPress={retry} testID="receipt-pdf-retry">
            {tr('apiFehler.retry')}
          </Button>
        </View>
      ) : state.status === 'loading' ? (
        <Text style={styles.info}>{tr('belege.preview.loading')}</Text>
      ) : (
        <>
          <Image
            source={{ uri: state.image }}
            resizeMode="contain"
            accessibilityLabel={`${title}, ${tr('belege.preview.seite', { page: state.page, pages: state.pages })}`}
            style={{ width, height: Math.round(width * state.aspect), backgroundColor: t.color.karte }}
            testID="receipt-pdf-seite"
          />
          {state.pages > 1 ? (
            <View style={styles.nav}>
              <Button variant="ghost" onPress={() => goTo(state.page - 1)} disabled={state.page <= 1} testID="receipt-pdf-zurueck">
                {tr('ausdruck.acroViewer.seiteZurueck')}
              </Button>
              <Text style={styles.info}>{tr('belege.preview.seite', { page: state.page, pages: state.pages })}</Text>
              <Button variant="ghost" onPress={() => goTo(state.page + 1)} disabled={state.page >= state.pages} testID="receipt-pdf-weiter">
                {tr('ausdruck.acroViewer.seiteWeiter')}
              </Button>
            </View>
          ) : null}
        </>
      )}
    </View>
  )
}

function makeStyles(t: UiTheme) {
  const stack: ViewStyle = { gap: t.space.s2, alignSelf: 'stretch' }
  const nav: ViewStyle = { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: t.space.s2 }
  const info: TextStyle = { ...t.type.small, color: t.color.tinte2, fontVariant: ['tabular-nums'] }
  return { stack, nav, info }
}
