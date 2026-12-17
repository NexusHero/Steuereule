import { act } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderHookWithQuery } from '../../../test/test-render'
import { useCopilotBridgeReceipts } from './useCopilotBridgeReceipts'

const mocks = vi.hoisted(() => ({ capture: vi.fn(), create: vi.fn(), name: vi.fn() }))
vi.mock('../../lib/receipts/captureReceipt', () => ({ captureReceipt: mocks.capture }))
vi.mock('../../lib/receipts/documentAssignment', async (original) => ({
  ...await original<typeof import('../../lib/receipts/documentAssignment')>(),
  createHolderFromDocument: mocks.create,
  takeNameIntoProfile: mocks.name,
}))
const file = new File(['test'], 'paper.pdf')
const parsed = { vendorCategory: 'sonstiges', summary: 'Prüfhinweis' }
function success(response: object, kind = 'chKrankenkasse') {
  return { ok: true, file, receiptId: 'receipt', kind, rawText: '', response: { parsed, ...response } }
}
function setup(isAuthenticated = true) {
  const setOpenChatError = vi.fn()
  const { result } = renderHookWithQuery(() => useCopilotBridgeReceipts({ taxYear: 2025, isAuthenticated, setOpenChatError }))
  const read = () => act(async () => { await result.current.captureReceiptFile(file) })
  return { result, read, setOpenChatError }
}

describe('chat receipt ownership and partial failures', () => {
  beforeEach(() => vi.resetAllMocks())

  it('does not open a file before login or on an assignment without a file', async () => {
    const { read, result } = setup(false)
    await read()
    await act(() => result.current.chooseDocumentHolder('B'))
    expect(mocks.capture).not.toHaveBeenCalled()
  })

  it('keeps one row after asking and assigning the same upload to another person', async () => {
    mocks.capture.mockResolvedValueOnce(success({ assignment: { question: { printedName: 'Test' } } }))
      .mockResolvedValueOnce(success({ assignment: { holder: 'B', alsoFor: ['A'] }, stagedAction: { actionId: 'new' }, filedInTaxYear: 2024 }))
    const { read, result } = setup()
    await read()
    expect(result.current.documentQuestion).toBeTruthy()
    expect(result.current.receiptNotice).toBeNull()
    await act(() => result.current.takeDocumentAlsoFor('B'))
    expect(mocks.capture).toHaveBeenLastCalledWith(file, expect.objectContaining({ holder: 'B', alsoFor: true, receiptId: 'receipt' }))
    expect(result.current.receiptResults).toHaveLength(1)
    expect(result.current.receiptLinkedActionIds.has('new')).toBe(true)
    expect(result.current.documentHolder).toMatchObject({ holder: 'B' })
    expect(result.current.documentQuestion).toBeNull()
    expect(result.current.assignmentBusy).toBe(false)
  })

  it('retains the assignment when the profile name cannot be written', async () => {
    mocks.capture.mockResolvedValueOnce(success({ assignment: { question: { printedName: 'Test' } } }))
      .mockResolvedValueOnce(success({ assignment: { holder: 'A' } }))
    mocks.name.mockResolvedValue('failed')
    const { read, result } = setup()
    await read()
    await act(() => result.current.confirmDocumentSelf(true))
    expect(result.current.assignmentError).toBeTruthy()
    expect(result.current.documentHolder?.holder).toBe('A')
    expect(result.current.receiptNotice).toBe(parsed.summary)
  })

  it('does not assign a document if creating a holder fails', async () => {
    mocks.create.mockResolvedValue(null)
    const { result } = setup()
    await act(() => result.current.createDocumentHolder('kind', { firstName: 'Eva', lastName: 'Test', birthDate: '', taxId: '' }))
    expect(result.current.assignmentError).toBeTruthy()
    expect(result.current.assignmentBusy).toBe(false)
    expect(mocks.capture).not.toHaveBeenCalled()
  })

  it.each(['lstb', 'chLetter', 'chLohnausweis'])('reports when B has a separate account for %s', async key => {
    mocks.capture.mockResolvedValueOnce(success({ [key]: { personNotRecordable: true, stagedActionIds: [] } }, key))
    const { read, result } = setup()
    await read()
    expect(result.current.receiptNotice).toBeTruthy()
    expect(result.current.receiptLinkedActionIds.size).toBe(0)
  })

  it('explains a medical invoice with no proposed action and a failed original upload', async () => {
    mocks.capture.mockResolvedValueOnce({ ...success({ parsed: { ...parsed, vendorCategory: 'krankheitskosten' } }, 'receipt'), receiptId: null, uploadError: new Error() })
    const { read, result } = setup()
    await read()
    expect(result.current.receiptNotice).toBe(parsed.summary)
    expect(result.current.receiptResults[0]?.key).toBe(file.name)
  })

  it('uses the stored receipt ID on failure, keeps the filename for a local failure and clears busy', async () => {
    mocks.capture.mockResolvedValueOnce({ ok: false, failure: 'parse_failed', error: new Error() }).mockRejectedValueOnce(new Error())
    const { result, read, setOpenChatError } = setup()
    await act(async () => { await result.current.readStoredReceipt(file, 'stored') })
    expect(setOpenChatError).toHaveBeenLastCalledWith(expect.any(String))
    await read()
    expect(result.current.receiptResults.map(r => r.key).sort()).toEqual([file.name, 'stored'])
    expect(result.current.parsingReceipt).toBe(false)
  })
})
