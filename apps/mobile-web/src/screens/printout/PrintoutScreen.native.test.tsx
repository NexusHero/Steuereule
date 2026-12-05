// The unlock of the printout bought in the store, in the app (ADR-0122 rule 7).
import { beforeEach, vi } from 'vitest'
import { http, HttpResponse } from 'msw'
import { server } from '../../../test/test-msw-server'
import { manualPaymentClock } from '../../../test/test-payment-clock'
import { PaymentClockProvider } from '../shared/usePaymentConfirmation'
import { PrintoutScreen } from './PrintoutScreen'
import { renderWithQuery } from '../../../test/test-render'
import { nativePurchaseCases, type FakeStore } from '../../../test/test-native-purchase'

const store = vi.hoisted(() => ({ purchase: vi.fn(), finish: vi.fn(), productPrice: vi.fn(), unfinished: vi.fn() }))
vi.mock('../../lib/native/platform', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../lib/native/platform')>()), isNativeApp: () => true, currentNativePlatform: () => 'ios' }))
vi.mock('../../lib/native/storeBilling', () => ({ storeBilling: { platform: 'ios', ...store } }))
vi.mock('./GlassFormPreview', () => ({ GlassFormPreview: () => null }))

beforeEach(() => {
  server.use(
    http.get('*/v1/steuerjahre/2025/freischaltung', () => HttpResponse.json({ status: 'offen' })),
    http.get('*/v1/steuerjahre/2025/ausdruck/pruefung', () => HttpResponse.json({ missing: [] })),
  )
})

nativePurchaseCases({
  store: store as unknown as FakeStore,
  tier: 'standard',
  button: 'ausdruck-bezahlen',
  render: () =>
    void renderWithQuery(
      <PaymentClockProvider value={manualPaymentClock()}>
        <PrintoutScreen year={2025} onBack={() => {}} onOpenMask={() => {}} onConfirm={() => {}} />
      </PaymentClockProvider>,
    ),
})
