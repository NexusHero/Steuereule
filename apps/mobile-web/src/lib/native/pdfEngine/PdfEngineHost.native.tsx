import { useEffect, useMemo, useRef, type ComponentType, type Ref } from 'react'
import { View } from 'react-native'
import { WebView } from 'react-native-webview'
import { buildEngineHtml, isEngineAddress } from './engineScript'
import { pdfEngine } from './pdfEngine'
import { PDFJS_MAIN, PDFJS_WORKER } from './pdfjsSources.generated'

/**
 * The props of the web view this host uses. The package types its props as an intersection of the iOS, Android and
 * Windows props that TypeScript 7 reduces to `never`, so the host states the few props it passes itself.
 */
interface EngineWebViewHandle {
  readonly injectJavaScript: (script: string) => void
}
interface EngineWebViewProps {
  readonly ref?: Ref<EngineWebViewHandle>
  readonly source: { readonly html: string; readonly baseUrl: string }
  readonly originWhitelist: readonly string[]
  readonly onShouldStartLoadWithRequest: (request: { readonly url: string }) => boolean
  readonly onMessage: (event: { readonly nativeEvent: { readonly data: string } }) => void
  readonly javaScriptEnabled: boolean
  readonly domStorageEnabled: boolean
  readonly cacheEnabled: boolean
  readonly incognito: boolean
  readonly allowFileAccess: boolean
  readonly allowFileAccessFromFileURLs: boolean
  readonly allowUniversalAccessFromFileURLs: boolean
  readonly setSupportMultipleWindows: boolean
  readonly mixedContentMode: 'never'
  readonly scrollEnabled: boolean
}
const EngineWebView = WebView as unknown as ComponentType<EngineWebViewProps>

/**
 * The one hidden web view that runs pdf.js (ADR-0122 rule 9). It is mounted once, at the root, and shows nothing:
 * the form viewer shows the pages it draws, the receipt reader its text. The page is built here from the pdf.js
 * sources the app carries; it loads nothing from the network and may not leave itself.
 */
export function PdfEngineHost() {
  const ref = useRef<EngineWebViewHandle>(null)
  const html = useMemo(() => buildEngineHtml({ main: PDFJS_MAIN, worker: PDFJS_WORKER }), [])

  useEffect(() => {
    pdfEngine.connect({
      send: (json) => ref.current?.injectJavaScript(`window.__engineReceive(${JSON.stringify(json)});true;`),
    })
    return () => pdfEngine.disconnect()
  }, [])

  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }}>
      <EngineWebView
        ref={ref}
        source={{ html, baseUrl: 'about:blank' }}
        originWhitelist={['about:*', 'blob:*']}
        onShouldStartLoadWithRequest={(request) => isEngineAddress(request.url)}
        onMessage={(event) => pdfEngine.receive(event.nativeEvent.data)}
        javaScriptEnabled
        domStorageEnabled={false}
        cacheEnabled={false}
        incognito
        allowFileAccess={false}
        allowFileAccessFromFileURLs={false}
        allowUniversalAccessFromFileURLs={false}
        setSupportMultipleWindows={false}
        mixedContentMode="never"
        scrollEnabled={false}
      />
    </View>
  )
}
