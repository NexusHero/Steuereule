// The microphone of the app: the system's speech recognition as a recorder, one WAV file per utterance.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createNativeMicrophone, levelOfVolume, type SpeechRecorderDevice, type WavFiles } from './nativeMicrophone'
import { samplesOfWav, wavFromSamples } from './wav'

function fakeDevice(overrides: Partial<SpeechRecorderDevice> = {}) {
  const volume: ((v: number) => void)[] = []
  const audioEnd: ((uri: string | null) => void)[] = []
  const end: (() => void)[] = []
  const log: string[] = []
  const device: SpeechRecorderDevice = {
    isAvailable: () => true,
    requestPermission: async () => true,
    start: () => void log.push('start'),
    stop: () => void log.push('stop'),
    abort: () => void log.push('abort'),
    onVolume: (l) => (volume.push(l), () => void volume.splice(volume.indexOf(l), 1)),
    onAudioEnd: (l) => (audioEnd.push(l), () => void audioEnd.splice(audioEnd.indexOf(l), 1)),
    onEnd: (l) => (end.push(l), () => void end.splice(end.indexOf(l), 1)),
    ...overrides,
  }
  return { device, log, volume: (v: number) => volume.forEach((l) => l(v)), finished: (uri: string | null) => audioEnd.slice().forEach((l) => l(uri)), systemEnded: () => end.slice().forEach((l) => l()), listeners: () => volume.length + audioEnd.length + end.length }
}

function fakeFiles(recordings: Record<string, ArrayBuffer>) {
  const removed: string[] = []
  const blobs: ArrayBuffer[] = []
  const files: WavFiles = {
    read: async (uri) => recordings[uri]!,
    remove: (uri) => void removed.push(uri),
    blobOf: async (wav) => (blobs.push(wav), new Blob(['wav'])),
  }
  return { files, removed, blobs }
}

const ONE_SECOND = wavFromSamples(new Float32Array(16_000).fill(0.25), 16_000)
beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('levelOfVolume', () => {
  it('is silent below zero and speaks from the threshold of the voice detector upward', () => {
    expect(levelOfVolume(-2)).toBe(0)
    expect(levelOfVolume(Number.NaN)).toBe(0)
    expect(levelOfVolume(0.01)).toBeGreaterThanOrEqual(0.02)
    expect(levelOfVolume(10)).toBeCloseTo(0.32, 5)
    expect(levelOfVolume(1000)).toBe(1)
  })
})

describe('the microphone of the app', () => {
  it('records from the moment it is open and reports the loudness', async () => {
    const { device, log, volume } = fakeDevice()
    const { files } = fakeFiles({})
    const levels: number[] = []
    await createNativeMicrophone(device, files).open((l) => levels.push(l))
    expect(log).toEqual(['start'])
    volume(5)
    expect(levels).toEqual([levelOfVolume(5)])
  })

  it('refuses without on-device recognition or without the permission', async () => {
    const { files } = fakeFiles({})
    await expect(createNativeMicrophone(fakeDevice({ isAvailable: () => false }).device, files).open(() => undefined)).rejects.toThrow('no speech recognition')
    await expect(createNativeMicrophone(fakeDevice({ requestPermission: async () => false }).device, files).open(() => undefined)).rejects.toThrow('refused')
  })

  it('hands over the last part of the utterance as a WAV and records on at once', async () => {
    const f = fakeDevice()
    const { files, removed, blobs } = fakeFiles({ 'file:///a.wav': ONE_SECOND })
    const session = await createNativeMicrophone(f.device, files).open(() => undefined)
    const taken = session.take(250)
    f.finished('file:///a.wav')
    await taken
    expect(f.log).toEqual(['start', 'stop', 'start'])
    const cut = samplesOfWav(blobs[0]!)!
    expect(cut.sampleRate).toBe(16_000)
    expect(cut.samples).toHaveLength(4_000)
    expect(removed).toEqual(['file:///a.wav'])
  })

  it('fails the utterance when nothing was recorded, the file is no WAV, or it never arrives', async () => {
    const f = fakeDevice()
    const { files } = fakeFiles({ 'file:///x.wav': new ArrayBuffer(8) })
    const session = await createNativeMicrophone(f.device, files).open(() => undefined)
    const none = session.take(500)
    f.finished(null)
    await expect(none).rejects.toThrow('nothing')
    const broken = session.take(500)
    f.finished('file:///x.wav')
    await expect(broken).rejects.toThrow('not a WAV')
    const late = session.take(500)
    const rejected = expect(late).rejects.toThrow('did not finish')
    await vi.advanceTimersByTimeAsync(5_001)
    await rejected
    expect(f.log.at(-1)).toBe('start')
  })

  it('throws a restarted session away: its file is not the next utterance', async () => {
    const f = fakeDevice()
    const { files, removed } = fakeFiles({ 'file:///new.wav': ONE_SECOND })
    const session = await createNativeMicrophone(f.device, files).open(() => undefined)
    session.restart()
    expect(f.log).toEqual(['start', 'abort', 'start'])
    const taken = session.take(100)
    f.finished('file:///old.wav')
    f.finished('file:///new.wav')
    await taken
    expect(removed).toEqual(['file:///old.wav', 'file:///new.wav'])
  })

  it('starts recording again when the system ended the session by itself', async () => {
    const f = fakeDevice()
    await createNativeMicrophone(f.device, fakeFiles({}).files).open(() => undefined)
    f.systemEnded()
    expect(f.log).toEqual(['start', 'start'])
  })

  it('does not start again after it was closed, and lets go of everything', async () => {
    const f = fakeDevice()
    const session = await createNativeMicrophone(f.device, fakeFiles({}).files).open(() => undefined)
    session.close()
    f.systemEnded()
    expect(f.log).toEqual(['start', 'abort'])
    await vi.advanceTimersByTimeAsync(5_001)
    expect(f.listeners()).toBe(0)
  })

  it('removes the file of a session nobody waits for', async () => {
    const f = fakeDevice()
    const { files, removed } = fakeFiles({})
    await createNativeMicrophone(f.device, files).open(() => undefined)
    f.finished('file:///orphan.wav')
    expect(removed).toEqual(['file:///orphan.wav'])
  })
})
