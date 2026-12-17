// A stored file is shown from a blob URL of the app's own origin. The API serves an XML file (an E-Rechnung) as a
// download in a sandbox (receipt.controller.ts); the blob URL drops those headers, so the frame itself must keep
// the document from running script or navigating the app. Only a PDF, which the browser's own viewer renders
// and which does not open in a sandboxed frame, goes without.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { server } from '../../../test/test-msw-server'
import { renderWithQuery } from '../../../test/test-render'
import { ReceiptFileModal } from './ReceiptFileModal'

const E_INVOICE = '<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"><h:script xmlns:h="http://www.w3.org/1999/xhtml">top.location = "https://example.invalid"</h:script></Invoice>'

function serve(contentType: string, body: string) {
  server.use(http.get('*/v1/belege/b-1/datei', () => new HttpResponse(body, { status: 200, headers: { 'Content-Type': contentType } })))
}

describe('the preview of a stored file', () => {
  const origCreate = URL.createObjectURL
  const origRevoke = URL.revokeObjectURL
  beforeEach(() => {
    URL.createObjectURL = vi.fn(() => 'blob:http://localhost/test-1')
    URL.revokeObjectURL = vi.fn()
  })
  afterEach(() => {
    URL.createObjectURL = origCreate
    URL.revokeObjectURL = origRevoke
  })

  it.each(['application/xml', 'text/xml', 'application/xml; charset=utf-8', 'text/html', 'application/octet-stream', ''])(
    'frames a file of type „%s“ in a sandbox that allows nothing',
    async (contentType) => {
      serve(contentType === '' ? 'application/x-unknown' : contentType, E_INVOICE)
      renderWithQuery(<ReceiptFileModal receiptId="b-1" fileName="rechnung.xml" onClose={() => {}} />)
      const frame = await screen.findByTitle('rechnung.xml')
      expect(frame.tagName).toBe('IFRAME')
      expect(frame.getAttribute('sandbox')).toBe('')
    },
  )

  it.each(['application/pdf', 'Application/PDF', 'application/pdf; qs=1'])('leaves a PDF („%s“) to the browser’s viewer', async (contentType) => {
    serve(contentType, '%PDF-1.7')
    renderWithQuery(<ReceiptFileModal receiptId="b-1" fileName="beleg.pdf" onClose={() => {}} />)
    const frame = await screen.findByTitle('beleg.pdf')
    expect(frame.hasAttribute('sandbox')).toBe(false)
    const download = screen.getByRole('link', { name: 'Herunterladen' })
    expect(download.getAttribute('download')).toBe('beleg.pdf')
    expect(download.style.minHeight).toBe('44px')
    expect(download.getAttribute('href')).toBe(frame.getAttribute('src'))
  })
})
