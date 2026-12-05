import { useEffect, useState } from 'react'
import { fetchReceiptFileBlob } from '@steuereule/api-client'

export type ReceiptFileState =
  | { readonly status: 'loading' }
  | { readonly status: 'error' }
  /** `uri` is what an image or a frame shows; `bytes` is the file itself where the app draws a PDF with its own engine. */
  | { readonly status: 'ready'; readonly uri: string; readonly contentType: string; readonly bytes?: Uint8Array }

/** The stored file of a receipt, decrypted by the API, as a blob URL of the page's own origin (revoked when it is left). */
export function useReceiptFile(receiptId: string | null): ReceiptFileState {
  const [state, setState] = useState<ReceiptFileState>({ status: 'loading' })

  useEffect(() => {
    if (receiptId === null) {
      setState({ status: 'loading' })
      return
    }
    let cancelled = false
    let activeObjectUrl: string | null = null
    setState({ status: 'loading' })

    void fetchReceiptFileBlob(receiptId)
      .then((res) => {
        if (cancelled) return
        if (!res.ok || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
          setState({ status: 'error' })
          return
        }
        const objectUrl = URL.createObjectURL(res.blob)
        activeObjectUrl = objectUrl
        setState({ status: 'ready', uri: objectUrl, contentType: res.mimeType })
      })
      .catch(() => {
        if (!cancelled) setState({ status: 'error' })
      })

    return () => {
      cancelled = true
      if (activeObjectUrl !== null && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(activeObjectUrl)
    }
  }, [receiptId])

  return state
}
