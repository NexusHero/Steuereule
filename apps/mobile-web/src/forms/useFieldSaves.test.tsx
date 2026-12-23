import { act, renderHook } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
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
