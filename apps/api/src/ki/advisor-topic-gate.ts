import type { AdvisorStreamEvent, AdvisorTopicCheck, AdvisorTopicOutcome, AdvisorTurnRequest, AdvisorTurnResult } from '@steuereule/core'
import type { AdvisorTopicGuardPort } from './advisor-topic-guard.js'

/** How the gated turn is run: the model's turn, and the refusal of an off-topic question. */
export interface GatedTurn {
  /** The model's turn. `beforeTools` holds its tools back until the verdict; `grayZone` answers only the tax side. */
  model(request: AdvisorTurnRequest, options: { readonly beforeTools?: () => Promise<void>; readonly grayZone?: boolean }): AsyncIterable<AdvisorStreamEvent>
  /** The fixed refusal of a question outside taxes, in the user's language. */
  refusal(topic: AdvisorTopicCheck): AsyncIterable<AdvisorStreamEvent>
}

/** The model's result with the guard's verdict and the time the guard took. */
export function withGuard(result: AdvisorTurnResult, topic: AdvisorTopicOutcome, guardMs: number | undefined): AdvisorTurnResult {
  return { ...result, topic, ...(result.timings && guardMs !== undefined ? { timings: { ...result.timings, guardMs } } : {}) }
}

const dropsTurn = (topic: AdvisorTopicOutcome): boolean => topic.verdict === 'off_topic' || topic.verdict === 'gray'

/**
 * The topic boundary of the owl (ADR-0069, ADR-0100): the guard sorts the question while the model already
 * works on it. Nothing of the model's turn reaches the user, and no tool runs, before the verdict; an
 * off-topic or grey-zone verdict drops the started turn (its first round is the price of a refusal).
 */
export class AdvisorTopicGate {
  /** Without a guard no topic is checked: the owl's prompt rule and the attack patterns remain (ADR-0069). */
  constructor(private readonly guard?: AdvisorTopicGuardPort) {}

  async check(request: AdvisorTurnRequest): Promise<AdvisorTopicOutcome> {
    if (request.topicCheck === 'skip') return { verdict: 'skipped' }
    if (!this.guard) return { verdict: 'unavailable', reason: 'not_configured' }
    return this.guard.check({ message: request.message, history: request.history ?? [] }, request.signal)
  }

  async *run(request: AdvisorTurnRequest, turn: GatedTurn): AsyncIterable<AdvisorStreamEvent> {
    // No guard to wait for (a question the app itself sent, or none configured): the model answers straight away.
    if (request.topicCheck === 'skip' || !this.guard) {
      const topic = await this.check(request)
      for await (const ev of turn.model(request, {})) {
        yield ev.event === 'done' ? { event: 'done', data: withGuard(ev.data as AdvisorTurnResult, topic, undefined) } : ev
      }
      return
    }

    // Measured, the guard took 1.3 to 3 s of every turn while the model waited.
    const guardStartedAt = Date.now()
    let guardMs: number | undefined
    const verdict: Promise<AdvisorTopicOutcome> = this.check(request)
      .catch((): AdvisorTopicOutcome => ({ verdict: 'unavailable', reason: 'error' }))
      .then((topic) => {
        guardMs = Date.now() - guardStartedAt
        return topic
      })
    const speculation = new AbortController()
    const beforeTools = async () => {
      if (dropsTurn(await verdict)) {
        speculation.abort()
        throw new Error('turn dropped by the topic guard')
      }
    }
    const speculative: AdvisorTurnRequest = { ...request, signal: request.signal ? AbortSignal.any([request.signal, speculation.signal]) : speculation.signal }
    const started = turn.model(speculative, { beforeTools })[Symbol.asyncIterator]()
    const held: AdvisorStreamEvent[] = []
    let next: Promise<IteratorResult<AdvisorStreamEvent>> | null = started.next()
    const decision = verdict.then(() => 'verdict' as const)
    // Hold what the model sends until the verdict is in; the loop ends with the verdict or with the turn.
    while (next !== null) {
      const first = await Promise.race([next, decision])
      if (first === 'verdict') break
      if (first.done) next = null
      else {
        held.push(first.value)
        next = started.next()
      }
    }
    const topic = await verdict

    if (dropsTurn(topic)) {
      speculation.abort()
      // The dropped turn ends on its own once the abort reaches it; nobody waits for it.
      next?.catch(() => undefined)
      void started.return?.(undefined).catch(() => undefined)
      if (topic.verdict === 'off_topic') {
        for await (const ev of turn.refusal(topic)) {
          yield ev.event === 'done' ? { event: 'done', data: { ...(ev.data as AdvisorTurnResult), topic } } : ev
        }
        return
      }
      // A grey zone is answered with its own instruction in the case, so the turn starts again with it.
      for await (const ev of turn.model(request, { grayZone: true })) {
        yield ev.event === 'done' ? { event: 'done', data: withGuard(ev.data as AdvisorTurnResult, topic, guardMs) } : ev
      }
      return
    }

    const tagged = (ev: AdvisorStreamEvent): AdvisorStreamEvent => (ev.event === 'done' ? { event: 'done', data: withGuard(ev.data as AdvisorTurnResult, topic, guardMs) } : ev)
    for (const ev of held) yield tagged(ev)
    while (next !== null) {
      const step: IteratorResult<AdvisorStreamEvent> = await next
      if (step.done) break
      yield tagged(step.value)
      next = started.next()
    }
  }
}
