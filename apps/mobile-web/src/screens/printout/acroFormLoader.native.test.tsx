// The form template in the app: fetched with the session and read by the PDF engine; a refusal is the API's error.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const loader = vi.hoisted(() => ({ fetchTemplate: null as null | ((year: number, form: string) => Promise<Uint8Array>), apiFetch: vi.fn() }))
vi.mock('./acroFormEngineLoader', () => ({
  createEngineLoader: (_engine: unknown, fetchTemplate: (year: number, form: string) => Promise<Uint8Array>) => {
    loader.fetchTemplate = fetchTemplate
    return { id: 'loader' }
  },
}))
vi.mock('../../lib/native/pdfEngine/pdfEngine', () => ({ pdfEngine: { id: 'engine' } }))
vi.mock('../../net/apiFetch', () => ({ apiFetch: loader.apiFetch }))
vi.mock('@steuereule/api-client', () => ({
  getApiClientBaseUrl: () => 'https://api.example.test',
  ApiError: class extends Error {
    constructor(
      public status: number,
      public body: unknown,
      public headers: unknown,
    ) {
      super('api error')
    }
  },
}))

import { DEFAULT_ACRO_FORM_LOADER } from './acroFormLoader.native'

beforeEach(() => loader.apiFetch.mockReset())

describe('DEFAULT_ACRO_FORM_LOADER (native)', () => {
  it('is the engine loader', () => {
    expect(DEFAULT_ACRO_FORM_LOADER).toEqual({ id: 'loader' })
  })

  it('fetches the template of a form and year with the session and returns its bytes', async () => {
    loader.apiFetch.mockResolvedValueOnce({ ok: true, arrayBuffer: async () => new Uint8Array([1, 2]).buffer })
    expect([...(await loader.fetchTemplate!(2025, 'anlage-n'))]).toEqual([1, 2])
    expect(loader.apiFetch).toHaveBeenCalledWith('https://api.example.test/v1/steuerjahre/2025/ausdruck/vorlage/anlage-n', { credentials: 'include' })
  })

  it('fails with the status of the API when the template is refused, whatever the body was', async () => {
    loader.apiFetch.mockResolvedValueOnce({ ok: false, status: 403, json: async () => ({ code: 'X' }), headers: new Headers() })
    await expect(loader.fetchTemplate!(2025, 'anlage-n')).rejects.toMatchObject({ status: 403, body: { code: 'X' } })
    loader.apiFetch.mockResolvedValueOnce({ ok: false, status: 502, json: async () => Promise.reject(new Error('html')), headers: new Headers() })
    await expect(loader.fetchTemplate!(2025, 'anlage-n')).rejects.toMatchObject({ status: 502, body: null })
  })
})
