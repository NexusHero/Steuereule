import { describe, expect, it } from 'vitest'
import { createTranscriptCollector } from './transcriptCollector'

describe('the dictation transcript collector', () => {
  it('joins the final passages in order', () => {
    const c = createTranscriptCollector()
    c.add([{ transcript: 'Ich habe ein Arbeitszimmer', isFinal: true }])
    c.add([{ transcript: 'und einen Drucker', isFinal: true }])
    expect(c.text()).toBe('Ich habe ein Arbeitszimmer und einen Drucker')
  })

  it('keeps the passage still being recognised, until the next report replaces it', () => {
    const c = createTranscriptCollector()
    c.add([{ transcript: 'Ich habe', isFinal: false }])
    c.add([{ transcript: 'Ich habe ein Zimmer', isFinal: false }])
    expect(c.text()).toBe('Ich habe ein Zimmer')
    c.add([{ transcript: 'Ich habe ein Zimmer', isFinal: true }])
    expect(c.text()).toBe('Ich habe ein Zimmer')
  })

  it('says nothing when nothing was recognised', () => {
    const c = createTranscriptCollector()
    c.add([{ transcript: '   ', isFinal: true }])
    expect(c.text()).toBe('')
  })
})
