// The owl's voice in the app: one passage after the other through the app's player, each kept as a file only while it plays.
import { describe, expect, it, vi } from 'vitest'
import { createNativeAudioOutput, type PlayerDevice } from './nativeAudioOutput'

function setup(options: { keepFails?: boolean; playThrows?: boolean } = {}) {
  let listener: ((status: { finished: boolean }) => void) | null = null
  const log: string[] = []
  const removed: string[] = []
  const player: PlayerDevice = {
    replace: (uri) => void log.push(`replace ${uri}`),
    play: () => {
      if (options.playThrows) throw new Error('no audio')
      log.push('play')
    },
    pause: () => void log.push('pause'),
    onStatus: (l) => {
      listener = l
      return () => void (listener = null)
    },
  }
  let n = 0
  const files = {
    keep: vi.fn(async () => {
      if (options.keepFails) throw new Error('disk full')
      const uri = `file:///cache/${++n}.wav`
      return { uri, remove: () => void removed.push(uri) }
    }),
  }
  const output = createNativeAudioOutput(() => player, files)
  return { output, log, removed, finish: () => listener?.({ finished: true }), progress: () => listener?.({ finished: false }), active: () => listener !== null }
}
const audio = new Blob(['wav'])
const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('the owl voice output of the app', () => {
  it('plays a passage to its end, then deletes its file', async () => {
    const s = setup()
    const played = s.output.play(audio)
    await flush()
    expect(s.log).toEqual(['replace file:///cache/1.wav', 'play'])
    s.progress()
    expect(s.removed).toEqual([])
    s.finish()
    await played
    expect(s.removed).toEqual(['file:///cache/1.wav'])
    expect(s.active()).toBe(false)
  })

  it('plays one passage after the other with the same player', async () => {
    const s = setup()
    const first = s.output.play(audio)
    await flush()
    s.finish()
    await first
    const second = s.output.play(audio)
    await flush()
    expect(s.log.filter((entry) => entry === 'play')).toHaveLength(2)
    s.finish()
    await second
    expect(s.removed).toEqual(['file:///cache/1.wav', 'file:///cache/2.wav'])
  })

  it('ends a stopped piece for its caller too, and deletes its file', async () => {
    const s = setup()
    const played = s.output.play(audio)
    await flush()
    s.output.stop()
    await expect(played).resolves.toBeUndefined()
    expect(s.log).toContain('pause')
    expect(s.removed).toEqual(['file:///cache/1.wav'])
  })

  it('a stop with nothing playing does nothing but pause', () => {
    const s = setup()
    expect(() => s.output.stop()).not.toThrow()
  })

  it('rejects when the device cannot play, and leaves no file behind', async () => {
    const s = setup({ playThrows: true })
    await expect(s.output.play(audio)).rejects.toThrow('audio playback failed')
    expect(s.removed).toEqual(['file:///cache/1.wav'])
  })

  it('rejects when the audio cannot be kept', async () => {
    const s = setup({ keepFails: true })
    await expect(s.output.play(audio)).rejects.toThrow('disk full')
  })
})
