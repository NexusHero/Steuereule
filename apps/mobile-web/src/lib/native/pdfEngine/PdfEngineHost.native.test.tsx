// The hidden web view that runs pdf.js: locked to its own page, wired to the engine, and taken off at unmount.
import { describe, expect, it, vi } from 'vitest'
import { render } from '@testing-library/react'

const host = vi.hoisted(() => ({
  props: null as null | Record<string, any>,
  injected: [] as string[],
  connect: vi.fn(),
  disconnect: vi.fn(),
  receive: vi.fn(),
}))
vi.mock('react-native-webview', async () => {
  const React = await import('react')
  return {
    WebView: React.forwardRef((props: Record<string, any>, ref: React.ForwardedRef<unknown>) => {
      host.props = props
      React.useImperativeHandle(ref, () => ({ injectJavaScript: (script: string) => host.injected.push(script) }))
      return null
    }),
  }
})
vi.mock('./pdfEngine', () => ({ pdfEngine: { connect: host.connect, disconnect: host.disconnect, receive: host.receive } }))
vi.mock('./pdfjsSources.generated', () => ({ PDFJS_MAIN: 'main-source', PDFJS_WORKER: 'worker-source' }))

import { PdfEngineHost } from './PdfEngineHost.native'

describe('PdfEngineHost (native)', () => {
  it('loads its own page only: nothing from the network, no storage, no file access, no second window', () => {
    render(<PdfEngineHost />)
    const p = host.props!
    expect(p['source'].baseUrl).toBe('about:blank')
    expect(p['source'].html).toContain('<script')
    expect(p['originWhitelist']).toEqual(['about:*', 'blob:*'])
    expect(p['onShouldStartLoadWithRequest']({ url: 'about:blank' })).toBe(true)
    expect(p['onShouldStartLoadWithRequest']({ url: 'https://evil.example/x' })).toBe(false)
    expect(p).toMatchObject({
      javaScriptEnabled: true,
      domStorageEnabled: false,
      cacheEnabled: false,
      incognito: true,
      allowFileAccess: false,
      allowFileAccessFromFileURLs: false,
      allowUniversalAccessFromFileURLs: false,
      setSupportMultipleWindows: false,
      mixedContentMode: 'never',
    })
  })

  it('sends the engine messages into the page, hands the page messages to the engine and disconnects on unmount', () => {
    const { unmount } = render(<PdfEngineHost />)
    const transport = host.connect.mock.calls.at(-1)![0] as { send: (json: string) => void }
    transport.send('{"id":1}')
    expect(host.injected[0]).toBe('window.__engineReceive("{\\"id\\":1}");true;')
    host.props!['onMessage']({ nativeEvent: { data: '{"id":2}' } })
    expect(host.receive).toHaveBeenCalledWith('{"id":2}')
    unmount()
    expect(host.disconnect).toHaveBeenCalled()
  })
})
