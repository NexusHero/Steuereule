// The owl's voice player of the app: expo-audio as the player, the app's cache as the place of the passage.
import { Blob as NodeBlob } from 'node:buffer'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const audio = vi.hoisted(() => ({
  statusListener: null as null | ((status: { didJustFinish: boolean }) => void),
  removed: 0,
  player: { replace: vi.fn(), play: vi.fn(), pause: vi.fn(), addListener: vi.fn() },
  setAudioModeAsync: vi.fn(async () => undefined),
}))
audio.player.addListener.mockImplementation((_name: string, listener: (status: { didJustFinish: boolean }) => void) => {
  audio.statusListener = listener
  return { remove: () => (audio.removed += 1) }
})
vi.mock('expo-audio', () => ({ createAudioPlayer: () => audio.player, setAudioModeAsync: audio.setAudioModeAsync }))

const fileState = vi.hoisted(() => ({ created: 0, written: null as Uint8Array | null, deleted: 0, exists: true }))
vi.mock('expo-file-system', () => ({
  Paths: { cache: 'cache' },
  File: class {
    uri = 'file:///cache/eule-stimme.wav'
    get exists() {
      return fileState.exists
    }
    create() {
      fileState.created += 1
    }
    write(bytes: Uint8Array) {
      fileState.written = bytes
    }
    delete() {
      fileState.deleted += 1
    }
  },
}))

import { deviceAudioOutput } from './audioOutput.native'

beforeEach(() => {
  fileState.created = 0
  fileState.deleted = 0
  fileState.exists = true
  audio.removed = 0
  audio.player.replace.mockClear()
  audio.player.play.mockClear()
})

describe('deviceAudioOutput', () => {
  it('plays a passage from a cache file, in silent mode with the microphone free, and deletes the file at its end', async () => {
    const output = deviceAudioOutput()!
    expect(audio.setAudioModeAsync).toHaveBeenCalledWith({ playsInSilentMode: true, allowsRecording: true })
    const played = output.play(new NodeBlob([new Uint8Array([1, 2, 3])]) as unknown as Blob)
    await vi.waitFor(() => expect(audio.player.play).toHaveBeenCalled())
    expect(audio.player.replace).toHaveBeenCalledWith({ uri: 'file:///cache/eule-stimme.wav' })
    expect([...fileState.written!]).toEqual([1, 2, 3])
    audio.statusListener!({ didJustFinish: false })
    audio.statusListener!({ didJustFinish: true })
    await played
    expect(fileState.deleted).toBe(1)
    expect(audio.removed).toBe(1)
  })

  it('stopping pauses the player and ends the passage for its caller; a file already gone is not deleted again', async () => {
    const output = deviceAudioOutput()!
    const played = output.play(new NodeBlob(['x']) as unknown as Blob)
    await vi.waitFor(() => expect(audio.player.play).toHaveBeenCalled())
    fileState.exists = false
    output.stop()
    await played
    expect(audio.player.pause).toHaveBeenCalled()
    expect(fileState.deleted).toBe(0)
  })
})
