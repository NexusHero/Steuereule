import { useEffect, useState } from 'react'
import { fetchReceiptFileBlob } from '@steuereule/api-client'
import { bytesToBase64 } from '../../lib/native/pdfEngine/pdfEngine'
import type { ReceiptFileState } from './useReceiptFile'

export type { ReceiptFileState }

/**
 * The stored file of a receipt in the app: React Native has no blob URLs for the page to show, so an image becomes a
 * data address and a PDF stays bytes for the app's PDF engine. Nothing is written to the device; it lives in memory
 * while the preview is open (ADR-0122 rule 10).
 */
export function useReceiptFile(receiptId: string | null): ReceiptFileState {
  const [state, setState] = useState<ReceiptFileState>({ status: 'loading' })

  useEffect(() => {
    if (receiptId === null) {
      setState({ status: 'loading' })
      return
    }
    let cancelled = false
    setState({ status: 'loading' })
    void (async () => {
      try {
        const res = await fetchReceiptFileBlob(receiptId)
        if (!res.ok) throw new Error('refused')
        const bytes = new Uint8Array(await (typeof res.blob.arrayBuffer === 'function' ? res.blob.arrayBuffer() : new Response(res.blob).arrayBuffer()))
        const contentType = res.mimeType.split(';')[0]!.trim().toLowerCase()
        if (cancelled) return
        setState({ status: 'ready', uri: `data:${contentType};base64,${bytesToBase64(bytes)}`, contentType: res.mimeType, bytes })
      } catch {
        if (!cancelled) setState({ status: 'error' })
      }
    })()
    return () => {
      cancelled = true
    }
  }, [receiptId])

  return state
}
