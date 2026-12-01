// The dictation worker answers only its own page (CodeQL #144). A dedicated worker's messages come from
// the page that started it, with an empty origin; a message that names any other origin is ignored.
// It tests the copy that is served (public/dictation/, written and verified by scripts/dictation-assets.mjs
// at install), next to the pinned transformers.js build it imports.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const pipeline = vi.fn()
vi.mock('../../../public/dictation/transformers.min.js', () => ({ env: { backends: { onnx: { wasm: {} } } }, pipeline }))

type Handler = (event: { data: unknown; origin: string }) => Promise<void>
let handler: Handler | undefined
const posted: unknown[] = []

beforeEach(async () => {
  vi.resetModules()
  pipeline.mockReset()
  pipeline.mockResolvedValue(async () => ({ text: ' Hallo ' }))
  posted.length = 0
  handler = undefined
  vi.stubGlobal('self', {
    location: { origin: 'https://app.example.test', href: 'https://app.example.test/dictation/dictation-worker.mjs' },
    addEventListener: (type: string, listener: Handler) => {
      if (type === 'message') handler = listener
    },
    postMessage: (message: unknown) => posted.push(message),
  })
  // A computed path: the served copy is generated (and git-ignored), so it has no type declaration.
  const servedWorker = '../../../public/dictation/dictation-worker.mjs'
  await import(/* @vite-ignore */ servedWorker)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const load = { type: 'load', files: ['config.json'], repo: 'onnx-community/whisper', revision: 'abc' }

describe('dictation worker', () => {
  it('loads the model for a message of its own page', async () => {
    await handler!({ data: load, origin: '' })
    expect(pipeline).toHaveBeenCalledOnce()
    expect(posted).toEqual([{ type: 'ready' }])
  })

  it('accepts a message that names its own origin', async () => {
    await handler!({ data: load, origin: 'https://app.example.test' })
    expect(posted).toEqual([{ type: 'ready' }])
  })

  it('ignores a message from any other origin: no model, no transcript, no answer', async () => {
    await handler!({ data: load, origin: 'https://evil.example' })
    await handler!({ data: { type: 'transcribe', id: 1, audio: new Float32Array(1) }, origin: 'https://evil.example' })
    expect(pipeline).not.toHaveBeenCalled()
    expect(posted).toEqual([])
  })
})
