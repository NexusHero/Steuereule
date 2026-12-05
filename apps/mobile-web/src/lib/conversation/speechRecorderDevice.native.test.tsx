// The speech recognition as the recorder of the spoken conversation, and the WAV files it leaves (ADR-0122 rule 10).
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
  AVAudioSessionCategory: { playAndRecord: 'playAndRecord' },
  AVAudioSessionCategoryOptions: { defaultToSpeaker: 'speaker', allowBluetooth: 'bluetooth' },
  AVAudioSessionMode: { default: 'default' },
  ExpoSpeechRecognitionModule: {
    ...recognition,
    addListener: (name: string, handler: (event: unknown) => void) => {
      recognition.handlers.set(name, handler)
      return { remove: () => recognition.removed.push(name) }
    },
  },
}))

const files = vi.hoisted(() => {
  const state = { exists: true, deleted: 0, written: null as Uint8Array | null, deleteThrows: false }
  class File {
    uri: string
    constructor(...parts: unknown[]) {
      this.uri = parts.map((part) => (typeof part === 'string' ? part : 'cache')).join('/')
    }
    get exists() {
      return state.exists
    }
    create() {}
    write(bytes: Uint8Array) {
      state.written = bytes
    }
    delete() {
      if (state.deleteThrows) throw new Error('gone')
      state.deleted += 1
    }
  }
  return { state, File }
})
vi.mock('expo-file-system', () => ({ File: files.File, Paths: { cache: 'cache' } }))

const fetched = vi.hoisted(() => ({ apiFetch: vi.fn() }))
vi.mock('../../net/apiFetch', () => fetched)

import { speechRecorderDevice, wavFiles } from './speechRecorderDevice.native'

beforeEach(() => {
  recognition.handlers.clear()
  recognition.removed.length = 0
  recognition.start.mockClear()
  files.state.exists = true
  files.state.deleted = 0
  files.state.written = null
  files.state.deleteThrows = false
  recognition.isRecognitionAvailable.mockReturnValue(true)
  recognition.supportsOnDeviceRecognition.mockReturnValue(true)
})

describe('speechRecorderDevice', () => {
  it('is available only when the recognition can run on the device', () => {
    expect(speechRecorderDevice.isAvailable()).toBe(true)
    recognition.supportsOnDeviceRecognition.mockReturnValue(false)
    expect(speechRecorderDevice.isAvailable()).toBe(false)
  })

  it('asks for the permission and says whether it was granted', async () => {
    expect(await speechRecorderDevice.requestPermission()).toBe(true)
    recognition.requestPermissionsAsync.mockResolvedValueOnce({ granted: false })
    expect(await speechRecorderDevice.requestPermission()).toBe(false)
  })

  it('starts German on-device recognition that keeps its session as a 16 kHz WAV and plays and records at once', () => {
    speechRecorderDevice.start()
    const options = recognition.start.mock.calls[0]![0]
    expect(options).toMatchObject({
      lang: 'de-DE',
      continuous: true,
      requiresOnDeviceRecognition: true,
      recordingOptions: { persist: true, outputSampleRate: 16_000, outputEncoding: 'pcmFormatInt16' },
      iosCategory: { category: 'playAndRecord', categoryOptions: ['speaker', 'bluetooth'], mode: 'default' },
      iosVoiceProcessingEnabled: true,
    })
  })

  it('stops and aborts the recognition', () => {
    speechRecorderDevice.stop()
    speechRecorderDevice.abort()
    expect(recognition.stop).toHaveBeenCalled()
    expect(recognition.abort).toHaveBeenCalled()
  })

  it('passes volume, the finished audio file and the end on, and each listener can be taken away', () => {
    const volume = vi.fn()
    const audio = vi.fn()
    const end = vi.fn()
    const offVolume = speechRecorderDevice.onVolume(volume)
    const offAudio = speechRecorderDevice.onAudioEnd(audio)
    const offEnd = speechRecorderDevice.onEnd(end)
    recognition.handlers.get('volumechange')!({ value: 4 })
    recognition.handlers.get('audioend')!({ uri: 'file:///a.wav' })
    recognition.handlers.get('end')!({})
    expect(volume).toHaveBeenCalledWith(4)
    expect(audio).toHaveBeenCalledWith('file:///a.wav')
    expect(end).toHaveBeenCalled()
    offVolume()
    offAudio()
    offEnd()
    expect(recognition.removed.sort()).toEqual(['audioend', 'end', 'volumechange'])
  })
})

describe('wavFiles', () => {
  it('reads a file through the app fetch', async () => {
    const buffer = new ArrayBuffer(4)
    fetched.apiFetch.mockResolvedValueOnce({ arrayBuffer: async () => buffer })
    expect(await wavFiles.read('file:///a.wav')).toBe(buffer)
  })

  it('removes a file that exists, and does not mind one the system took away or that cannot be deleted', () => {
    wavFiles.remove('file:///a.wav')
    expect(files.state.deleted).toBe(1)
    files.state.exists = false
    wavFiles.remove('file:///a.wav')
    expect(files.state.deleted).toBe(1)
    files.state.exists = true
    files.state.deleteThrows = true
    expect(() => wavFiles.remove('file:///a.wav')).not.toThrow()
  })

  it('writes the WAV to the cache, reads it as a blob and deletes the file again, also when reading fails', async () => {
    const blob = new Blob(['x'])
    fetched.apiFetch.mockResolvedValueOnce({ blob: async () => blob })
    expect(await wavFiles.blobOf(new Uint8Array([1, 2, 3]).buffer)).toBe(blob)
    expect([...files.state.written!]).toEqual([1, 2, 3])
    expect(files.state.deleted).toBe(1)
    fetched.apiFetch.mockRejectedValueOnce(new Error('unreadable'))
    await expect(wavFiles.blobOf(new ArrayBuffer(1))).rejects.toThrow('unreadable')
    expect(files.state.deleted).toBe(2)
  })
})
