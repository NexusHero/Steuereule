import { act, renderHook } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { patchQueue } from './certificateEdits'
import { useFieldSaves } from './useFieldSaves'

it('waits for the last outstanding field repair before allowing a strict exit', async () => {
  const { result } = renderHook(() => useFieldSaves({ requireSuccess: true }))
  const leave = vi.fn()
  await act(async () => {
    result.current.trackField('a', Promise.reject(new Error('a')))
    result.current.trackField('b', Promise.reject(new Error('b')))
  })
  await act(async () => {
    result.current.trackField('c', Promise.resolve())
    result.current.trackField('b', Promise.resolve())
    result.current.flushThen(leave)
  })
  expect(leave).not.toHaveBeenCalled()
  expect(result.current.saveError).toBeTruthy()
  await act(async () => {
    result.current.trackField('a', Promise.resolve())
    result.current.flushThen(leave)
  })
  expect(leave).toHaveBeenCalledOnce()
  expect(result.current.saveError).toBeNull()
})

it('does not let an older completion override a newer save of the same field', async () => {
  const { result } = renderHook(() => useFieldSaves())
  let resolveOlder!: () => void
  const older = new Promise<void>((resolve) => { resolveOlder = resolve })
  await act(async () => {
    result.current.trackField('a', older)
    result.current.trackField('a', Promise.reject(new Error('latest value failed')))
  })
  await act(async () => resolveOlder())
  expect(result.current.saveError).toMatchObject({ message: 'latest value failed' })
})

it('keeps a patch failure visible until the queue has saved that field too', async () => {
  const { result } = renderHook(() => useFieldSaves({ requireSuccess: true }))
  const queue = patchQueue<{ premium?: number; pension?: number }>()
  const save = vi.fn().mockRejectedValueOnce(new Error('premium')).mockResolvedValue(undefined)
  await act(async () => {
    result.current.trackField('provision', queue.enqueue({ premium: 12 }, save), queue)
    result.current.trackField('provision', queue.enqueue({ pension: 80 }, save), queue)
  })
  expect(result.current.saveError).toMatchObject({ message: 'premium' })
  await act(async () => {
    result.current.trackField('provision', queue.retry(save)!, queue)
  })
  expect(save).toHaveBeenLastCalledWith({ premium: 12 })
  expect(result.current.saveError).toBeNull()
})
