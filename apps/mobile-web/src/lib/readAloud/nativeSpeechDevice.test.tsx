// Reading an answer aloud with the device's own voice in the app: the system's text to speech behind the browser's seam.
import { describe, expect, it, vi } from 'vitest'
import { createSystemSpeechDevice, type SystemSpeech } from './nativeSpeechDevice'
import { readAloud, resetReadAloud, voiceFor } from './readAloud'

function setup(voices: { identifier: string; language: string }[] = [{ identifier: 'de.anna', language: 'de_DE' }, { identifier: 'en.sam', language: 'en-US' }]) {
  const spoken: { text: string; options: Parameters<SystemSpeech['speak']>[1] }[] = []
  const speech: SystemSpeech = {
    speak: (text, options) => void spoken.push({ text, options }),
    stop: vi.fn(),
    voices: async () => voices,
  }
  return { speech, spoken, device: createSystemSpeechDevice(speech) }
}
const voicesLoaded = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('the device voice of the app', () => {
  it('knows its voices once the system has listed them, and tells the listeners', async () => {
    const { device } = setup()
    const heard = vi.fn()
    device.synth.addEventListener?.('voiceschanged', heard)
    expect(device.synth.getVoices()).toEqual([])
    await voicesLoaded()
    expect(heard).toHaveBeenCalledTimes(1)
    expect(device.synth.getVoices().map((voice) => voice.lang)).toEqual(['de-DE', 'en-US'])
    expect(voiceFor(device, 'de')?.lang).toBe('de-DE')
    expect(voiceFor(device, 'fr')).toBeUndefined()
  })

  it('stops telling a listener that left', async () => {
    const { device } = setup()
    const heard = vi.fn()
    device.synth.addEventListener?.('voiceschanged', heard)
    device.synth.removeEventListener?.('voiceschanged', heard)
    await voicesLoaded()
    expect(heard).not.toHaveBeenCalled()
  })

  it('survives a system that cannot list voices', async () => {
    const speech: SystemSpeech = { speak: vi.fn(), stop: vi.fn(), voices: async () => Promise.reject(new Error('no engine')) }
    const device = createSystemSpeechDevice(speech)
    await voicesLoaded()
    expect(device.synth.getVoices()).toEqual([])
  })

  it('speaks an utterance in the language and with the voice that was chosen, and says when it ended or failed', async () => {
    const { device, spoken } = setup()
    await voicesLoaded()
    const utterance = device.utterance('Guten Tag')
    utterance.lang = 'de-DE'
    utterance.voice = voiceFor(device, 'de') ?? null
    const ended = vi.fn()
    const failed = vi.fn()
    utterance.addEventListener('end', ended)
    utterance.addEventListener('error', failed)
    device.synth.speak(utterance)
    expect(spoken[0]).toMatchObject({ text: 'Guten Tag', options: { language: 'de-DE', voice: 'de.anna' } })
    spoken[0]!.options.onDone()
    expect(ended).toHaveBeenCalledTimes(1)
    spoken[0]!.options.onStopped()
    expect(ended).toHaveBeenCalledTimes(2)
    spoken[0]!.options.onError()
    expect(failed).toHaveBeenCalledTimes(1)
  })

  it('cancels what is spoken through the system', () => {
    const { device, speech } = setup()
    device.synth.cancel()
    expect(speech.stop).toHaveBeenCalled()
  })

  it('reads an answer through the same call as the web, and offers nothing for a language without a voice', async () => {
    const { device, spoken } = setup()
    await voicesLoaded()
    readAloud('a1', ['Erster Satz.', 'Zweiter Satz.'], 'de-DE', { device })
    expect(spoken.map((entry) => entry.text)).toEqual(['Erster Satz.', 'Zweiter Satz.'])
    resetReadAloud()
    readAloud('a2', ['Bonjour'], 'fr', { device })
    expect(spoken).toHaveLength(2)
  })
})
