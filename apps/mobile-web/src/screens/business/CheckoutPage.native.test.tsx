// The unlock of the self-employment tier bought in the store, in the app (ADR-0122 rule 7, ADR-0101 section 21).
import { vi } from 'vitest'
import { CheckoutPage } from './CheckoutPage'
import { renderWithQuery } from '../../../test/test-render'
import { nativePurchaseCases, type FakeStore } from '../../../test/test-native-purchase'
import { http, HttpResponse } from 'msw'
import { server } from '../../../test/test-msw-server'
import { beforeEach } from 'vitest'

const store = vi.hoisted(() => ({ purchase: vi.fn(), finish: vi.fn(), productPrice: vi.fn(), unfinished: vi.fn() }))
vi.mock('../../lib/native/platform', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../lib/native/platform')>()), isNativeApp: () => true, currentNativePlatform: () => 'ios' }))
vi.mock('../../lib/native/storeBilling', () => ({ storeBilling: { platform: 'ios', ...store } }))

beforeEach(() => {
  server.use(http.get('*/v1/steuerjahre/2025/freischaltung', () => HttpResponse.json({ status: 'offen' })))
})

nativePurchaseCases({
  store: store as unknown as FakeStore,
  tier: 'selbststaendig',
  button: 'checkout-selbststaendig',
  render: () => void renderWithQuery(<CheckoutPage taxYear={2025} person="A" onBack={() => {}} onOpenPage={() => {}} />),
})
