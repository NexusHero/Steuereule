import { decodeAdvisorEvent, type AdvisorRunEvent } from './advisorEvent'
import { createFrameBatcher } from './frameBatcher'
import { followRun, type FollowRunOptions } from './runStream'

type ControlEvent = Exclude<AdvisorRunEvent, { event: 'token' | 'reasoning' }>

interface AdvisorRunOptions extends Omit<FollowRunOptions, 'onFrame' | 'onReconnecting'> {
  readonly onEvent: (event: ControlEvent) => void
  readonly onText: (text: string) => void
  readonly onReasoning: (text: string) => void
  readonly onReconnecting: (active: boolean) => void
}

/** One pair of buffers per answer, retained across reconnects but never beyond this run. */
export async function followAdvisorRun({ onEvent, onText, onReasoning, onReconnecting, ...options }: AdvisorRunOptions) {
  const text = createFrameBatcher(onText)
  const reasoning = createFrameBatcher(onReasoning)
  let partialText = ''
  let reconnecting = false
  function discard() {
    text.cancel()
    reasoning.cancel()
  }
  options.signal.addEventListener('abort', discard, { once: true })
  try {
    const result = await followRun({
      ...options,
      onReconnecting() {
        reconnecting = true
        onReconnecting(true)
      },
      onFrame(frame) {
        const decoded = decodeAdvisorEvent(frame)
        if (!decoded) return
        if (reconnecting) {
          reconnecting = false
          onReconnecting(false)
        }
        switch (decoded.event) {
          case 'token':
            partialText += decoded.data.text
            text.push(decoded.data.text)
            return
          case 'reasoning':
            reasoning.push(decoded.data.text)
            return
          case 'error':
            discard()
            break
          case 'done':
            text.flush()
            reasoning.flush()
            break
        }
        onEvent(decoded)
      },
    })
    return { result, partialText }
  } finally {
    options.signal.removeEventListener('abort', discard)
    discard()
  }
}
