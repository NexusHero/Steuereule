/** A result event of the system's speech recognition: the words so far and whether they are final. */
export interface SpeechResult {
  readonly transcript: string
  readonly isFinal: boolean
}

/**
 * Collects what the system recognised while the microphone was open. With `continuous` recognition the system
 * reports each finished passage as a final result; a passage still being worked on is replaced by the next report.
 * The words come back in one piece when the user stops.
 */
export function createTranscriptCollector(): { readonly add: (results: readonly SpeechResult[]) => void; readonly text: () => string } {
  const finished: string[] = []
  let pending = ''
  return {
    add(results) {
      for (const { transcript, isFinal } of results) {
        const words = transcript.trim()
        if (isFinal) {
          if (words !== '') finished.push(words)
          pending = ''
        } else {
          pending = words
        }
      }
    },
    text() {
      return [...finished, pending].filter((part) => part !== '').join(' ')
    },
  }
}
