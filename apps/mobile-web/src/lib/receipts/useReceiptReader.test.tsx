// The per-screen upload pipeline: the progress and outcome of every Beleg are kept apart, and a
// question "Für wen?" is answered by reading the same stored file again, never by a second upload.
import { CreateReceiptDtoKind } from '@steuereule/api-client'
import { act, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  hapticWarning: vi.fn(),
  captureReceipt: vi.fn(),
  storeReceipt: vi.fn(),
  createHolderFromDocument: vi.fn(),
  takeNameIntoProfile: vi.fn(async (): Promise<'taken' | 'kept' | 'failed'> => 'taken'),
}))
vi.mock('@steuereule/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@steuereule/ui')>()),
  hapticWarning: mocks.hapticWarning,
}))
vi.mock('./storeReceipt', () => ({ storeReceipt: mocks.storeReceipt }))
vi.mock('./captureReceipt', () => ({ captureReceipt: mocks.captureReceipt }))
vi.mock('./documentAssignment', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./documentAssignment')>()),
  createHolderFromDocument: mocks.createHolderFromDocument,
  takeNameIntoProfile: mocks.takeNameIntoProfile,
}))

import { useReceiptReader, type ReceiptReadContext } from './useReceiptReader'
import { makeTestQueryClient, renderHookWithQuery } from '../../../test/test-render'

const file = new File(['%PDF'], 'lstb.pdf', { type: 'application/pdf' })
const PROCESSING = { state: 'vorschlaege', reason: null, pending: 1, applied: 0, draftsTaxYear: 2025 }
const OK = { ok: true, kind: 'lstb', receiptId: 'r1', rawText: 'text', textSource: 'pdf_text', response: { processing: PROCESSING } }
const ASKING = {
  ...OK,
  rawText: 'Lohnsteuerbescheinigung 2025\nName: Nora Sommer',
  response: { processing: PROCESSING, assignment: { question: { printedName: 'Nora Sommer', options: [] } } },
}

function setup(context?: ReceiptReadContext) {
  const queryClient = makeTestQueryClient()
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries')
  const hook = renderHookWithQuery(() => useReceiptReader({ taxYear: 2025, ...(context ? { context } : {}) }), { client: queryClient })
  return { ...hook, invalidate }
}

beforeEach(() => {
  mocks.hapticWarning.mockClear()
  mocks.captureReceipt.mockReset()
  mocks.storeReceipt.mockReset()
  mocks.createHolderFromDocument.mockReset()
  mocks.takeNameIntoProfile.mockClear()
})

describe('useReceiptReader.read', () => {
  it('keeps the outcome of the read under the Beleg’s key and refreshes the lists', async () => {
    mocks.captureReceipt.mockResolvedValue(OK)
    const { result, invalidate } = setup()

    await act(async () => {
      await result.current.read('a', file)
    })

    expect(result.current.entries.a).toMatchObject({ phase: null, outcome: { state: 'vorschlaege', pending: 1 }, question: null, error: null })
    expect(invalidate).toHaveBeenCalled()
  })

  it('tells the pipeline the entry’s context, and an already stored Beleg', async () => {
    mocks.captureReceipt.mockResolvedValue(OK)
    const { result } = setup({ expectedKind: 'lstb' as never, mask: 'lstb' as never, person: 'B', kind: 'lstb', area: 'B' })

    await act(async () => {
      await result.current.read('a', file, 'stored-1')
    })

    expect(mocks.captureReceipt.mock.calls[0]![1]).toMatchObject({ taxYear: 2025, stageDraft: true, receiptId: 'stored-1', expectedKind: 'lstb', mask: 'lstb', person: 'B', kind: 'lstb', area: 'B' })
  })

  it('shows the progress phases while it reads', async () => {
    mocks.captureReceipt.mockImplementation(async (_file: File, options: { onPhase: (p: string) => void }) => {
      options.onPhase('ocr')
      return OK
    })
    const { result } = setup()
    await act(async () => {
      await result.current.read('a', file)
    })
    expect(result.current.entries.a?.phase).toBeNull()
  })

  it('files the invalidation of the year the Beleg was filed in as well', async () => {
    mocks.captureReceipt.mockResolvedValue({ ...OK, response: { processing: PROCESSING, filedInTaxYear: 2024 } })
    const { result, invalidate } = setup()
    await act(async () => {
      await result.current.read('a', file)
    })
    expect(invalidate.mock.calls.length).toBeGreaterThanOrEqual(5)
  })

  it('records a failure as an unreadable Beleg instead of throwing', async () => {
    mocks.captureReceipt.mockResolvedValue({ ok: false, failure: 'empty_text', receiptId: 'r1', processing: null })
    const { result } = setup()
    await act(async () => {
      await result.current.read('a', file)
    })
    expect(result.current.entries.a?.outcome).toMatchObject({ state: 'nicht_lesbar', reason: 'kein_text' })
  })

  it('treats a pipeline that throws as a failed parse', async () => {
    mocks.captureReceipt.mockRejectedValue(new Error('boom'))
    const { result } = setup()
    await act(async () => {
      await result.current.read('a', file, 'r9')
    })
    expect(result.current.entries.a?.outcome).toMatchObject({ state: 'nicht_lesbar', reason: 'lesefehler' })
  })
})

describe('the question "Für wen?"', () => {
  it('keeps the question with the details printed on the document', async () => {
    mocks.captureReceipt.mockResolvedValue(ASKING)
    const { result } = setup()
    await act(async () => {
      await result.current.read('a', file)
    })
    expect(result.current.entries.a?.question?.question).toMatchObject({ printedName: 'Nora Sommer' })
  })

  it('answers by reading the stored file again for the chosen holder, without a new upload', async () => {
    mocks.captureReceipt.mockResolvedValueOnce(ASKING).mockResolvedValueOnce(OK)
    const { result } = setup({ kind: 'lstb', area: 'A' })
    await act(async () => {
      await result.current.read('a', file)
    })

    await act(async () => {
      await result.current.choose('a', 'B')
    })

    const second = mocks.captureReceipt.mock.calls[1]![1]
    expect(second).toMatchObject({ holder: 'B', kind: 'lstb', receiptId: 'r1' })
    expect(second).not.toHaveProperty('area')
    expect(result.current.entries.a?.question).toBeNull()
  })

  it('does nothing for a Beleg it has not read', async () => {
    const { result } = setup()
    await act(async () => {
      await result.current.choose('missing', 'B')
      await result.current.create('missing', 'B', { firstName: 'a', lastName: 'b', birthDate: '2000-01-01', taxId: '' })
      await result.current.confirmSelf('missing', true)
    })
    expect(mocks.captureReceipt).not.toHaveBeenCalled()
  })

  it('creates the person and reads again for them', async () => {
    mocks.captureReceipt.mockResolvedValueOnce(ASKING).mockResolvedValueOnce(OK)
    mocks.createHolderFromDocument.mockResolvedValue('kind:k1')
    const { result } = setup()
    await act(async () => {
      await result.current.read('a', file)
    })

    await act(async () => {
      await result.current.create('a', 'kind', { firstName: 'Lio', lastName: 'S', birthDate: '2019-04-03', taxId: '' })
    })

    expect(mocks.captureReceipt.mock.calls[1]![1]).toMatchObject({ holder: 'kind:k1' })
  })

  it('says so and does not read again when the person could not be created', async () => {
    mocks.captureReceipt.mockResolvedValueOnce(ASKING)
    mocks.createHolderFromDocument.mockResolvedValue(null)
    const { result } = setup()
    await act(async () => {
      await result.current.read('a', file)
    })

    await act(async () => {
      await result.current.create('a', 'B', { firstName: 'N', lastName: 'S', birthDate: '1990-01-01', taxId: '' })
    })

    await waitFor(() => expect(result.current.entries.a?.error).toBeTruthy())
    expect(mocks.captureReceipt).toHaveBeenCalledTimes(1)
  })

  it('confirms "that is me", taking the printed name into the profile only on request', async () => {
    mocks.captureReceipt.mockResolvedValue(ASKING)
    const { result } = setup()
    await act(async () => {
      await result.current.read('a', file)
    })

    await act(async () => {
      await result.current.confirmSelf('a', false)
    })
    expect(mocks.takeNameIntoProfile).not.toHaveBeenCalled()
    expect(mocks.captureReceipt.mock.calls[1]![1]).toMatchObject({ holder: 'A' })

    await act(async () => {
      await result.current.confirmSelf('a', true)
    })
    expect(mocks.takeNameIntoProfile).toHaveBeenCalledOnce()
  })

  it('WEB-32: says so when the name could not go into the profile, and still assigns the Beleg', async () => {
    mocks.captureReceipt.mockResolvedValue(ASKING)
    mocks.takeNameIntoProfile.mockResolvedValueOnce('failed')
    const { result } = setup()
    await act(async () => {
      await result.current.read('a', file)
    })
    await act(async () => {
      await result.current.confirmSelf('a', true)
    })
    expect(mocks.captureReceipt.mock.calls[1]![1]).toMatchObject({ holder: 'A' })
    expect(result.current.entries['a']?.error).toBe('Dein Name konnte nicht ins Profil übernommen werden. Der Beleg ist dir trotzdem zugeordnet – trag den Namen bitte im Profil ein.')
  })
})

describe('useReceiptReader.storeAndRead', () => {
  it('exposes the stored original before recognition and reuses it when reading again', async () => {
    const { result } = setup()
    const saved = vi.fn()
    mocks.storeReceipt.mockResolvedValue({ ok: true, id: 'r1' })
    mocks.captureReceipt.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(OK)
    await act(async () => {
      const first = await result.current.storeAndRead(file, CreateReceiptDtoKind.Sonstiges, saved)
      expect(first).toMatchObject({ stored: true, result: { ok: false } })
      await result.current.read('r1', file, 'r1')
    })
    expect(saved).toHaveBeenCalledWith('r1')
    expect(saved).toHaveBeenCalledBefore(mocks.captureReceipt)
    expect(mocks.storeReceipt).toHaveBeenCalledTimes(1)
    expect(mocks.captureReceipt.mock.calls.map(([, options]) => options.receiptId)).toEqual(['r1', 'r1'])
  })

  it('does not store an unsupported file or read a failed upload', async () => {
    const { result } = setup()
    const saved = vi.fn()
    mocks.storeReceipt.mockResolvedValue({ ok: false, error: new TypeError('offline') })
    const upload = (f: File) => result.current.storeAndRead(f, CreateReceiptDtoKind.Sonstiges, saved)
    expect(await upload(new File(['x'], 'x.exe'))).toMatchObject({ stored: false, retry: false })
    expect(mocks.hapticWarning).toHaveBeenCalledOnce()
    expect(await upload(file)).toMatchObject({ stored: false, retry: true })
    expect(mocks.hapticWarning).toHaveBeenCalledTimes(2)
    expect(mocks.storeReceipt).toHaveBeenCalledTimes(1)
    expect(saved).not.toHaveBeenCalled()
    expect(mocks.captureReceipt).not.toHaveBeenCalled()
  })
})
