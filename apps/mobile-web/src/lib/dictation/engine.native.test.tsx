// The dictation engine of the app (ADR-0061 native slice): the system's recognition behind the same engine seam.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const recognition = vi.hoisted(() => {
  const handlers = new Map<string, (event: unknown) => void>()
  return {
    handlers,
    removed: [] as string[],
    isRecognitionAvailable: vi.fn(() => true),
    supportsOnDeviceRecognition: vi.fn(() => true),
    requestPermissionsAsync: vi.fn(async () => ({ granted: true })),
    start: vi.fn(),
    stop: vi.fn(),
    abort: vi.fn(),
  }
})
vi.mock('expo-speech-recognition', () => ({
  ExpoSpeechRecognitionModule: {
    ...recognition,
    addListener: (name: string, handler: (event: unknown) => void) => {
      recognition.handlers.set(name, handler)
      return { remove: () => recognition.removed.push(name) }
    },
  },
}))

import { deviceDictationEngine } from './engine.native'

beforeEach(() => {
  recognition.handlers.clear()
  recognition.removed.length = 0
  recognition.isRecognitionAvailable.mockReturnValue(true)
  recognition.supportsOnDeviceRecognition.mockReturnValue(true)
  recognition.requestPermissionsAsync.mockResolvedValue({ granted: true })
  recognition.start.mockClear()
})

const say = (transcript: string, isFinal: boolean) => recognition.handlers.get('result')!({ isFinal, results: [{ transcript }] })

describe('deviceDictationEngine', () => {
  it('is supported only where the recognition runs on the device itself', async () => {
    expect(await deviceDictationEngine.support()).toEqual({ supported: true })
    recognition.supportsOnDeviceRecognition.mockReturnValue(false)
    expect(await deviceDictationEngine.support()).toEqual({ supported: false, reason: 'no-microphone' })
    recognition.isRecognitionAvailable.mockReturnValue(false)
    expect(await deviceDictationEngine.support()).toEqual({ supported: false, reason: 'no-microphone' })
  })

  it('has no model to fetch: it is always there and nothing is downloaded or deleted', async () => {
    expect(await deviceDictationEngine.isModelCached()).toBe(true)
    await expect(deviceDictationEngine.downloadModel(() => undefined)).resolves.toBeUndefined()
    await expect(deviceDictationEngine.deleteModel()).resolves.toBeUndefined()
  })

  it('refuses without the permission and starts nothing', async () => {
    recognition.requestPermissionsAsync.mockResolvedValue({ granted: false })
    await expect(deviceDictationEngine.record()).rejects.toThrow(/permission/)
    expect(recognition.start).not.toHaveBeenCalled()
  })

  it('records on the device in German and hands back what was recognised once stopped', async () => {
    const recording = await deviceDictationEngine.record()
    expect(recognition.start).toHaveBeenCalledWith({ lang: 'de-DE', interimResults: true, continuous: true, requiresOnDeviceRecognition: true })
    say('ich habe', false)
    say('ich habe ein Homeoffice', true)
    say('und', false)
    const stopped = recording.stop()
    recognition.handlers.get('end')!({})
    const audio = await stopped
    expect(audio.length).toBe(0)
    expect(recognition.stop).toHaveBeenCalled()
    expect(recognition.removed.sort()).toEqual(['end', 'error', 'result'])
    expect(await deviceDictationEngine.transcribe(audio)).toBe('ich habe ein Homeoffice und')
    expect(await deviceDictationEngine.transcribe(audio)).toBe('')
  })

  it('also ends when the recognition fails, so stopping never hangs', async () => {
    const recording = await deviceDictationEngine.record()
    const stopped = recording.stop()
    recognition.handlers.get('error')!({})
    await expect(stopped).resolves.toBeDefined()
  })

  it('aborts and lets go of its listeners when cancelled', async () => {
    const recording = await deviceDictationEngine.record()
    recording.cancel()
    expect(recognition.abort).toHaveBeenCalled()
    expect(recognition.removed.sort()).toEqual(['end', 'error', 'result'])
  })
})
