import { expect, it, vi } from 'vitest'
import { commitAll } from './certificateEdits'

it('validates remaining fields after a failed commit and keeps the sheet open', () => {
  const valid = vi.fn(() => true)
  const invalid = vi.fn(() => false)
  expect(commitAll(new Set([invalid, valid]))).toBe(false)
  expect(valid).toHaveBeenCalledOnce()
  expect(invalid).toHaveBeenCalledOnce()
  expect(commitAll(new Set([valid]))).toBe(true)
})
