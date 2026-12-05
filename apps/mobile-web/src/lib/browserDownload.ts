/**
 * Hands a blob to the browser as a file download (the data export, a printout, a calendar entry, a booking list).
 * The native app shares the file through the system's share sheet instead (`browserDownload.native.ts`).
 */
export function triggerBrowserDownload(blob: Blob, filename: string): void {
  if (typeof document === 'undefined') return
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}
