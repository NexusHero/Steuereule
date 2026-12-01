import type { TransactionRunner } from '../../src/common/transaction-runner.js'

/**
 * A unit of work over in-memory fakes that behaves like the Prisma runner where a unit test can see it: a throw
 * inside `run` restores every given fake to its state before `run`, and runs are taken one after another, the way
 * a transaction holding a row lock makes the next one wait. A nested `run` joins the open one.
 */
export class RollingBackTransactionRunner implements TransactionRunner {
  readonly rollsBack = true
  private active = false
  private queue: Promise<unknown> = Promise.resolve()

  constructor(private readonly fakes: readonly object[]) {}

  isActive(): boolean {
    return this.active
  }

  run<T>(work: () => Promise<T>): Promise<T> {
    if (this.active) return work()
    const next = this.queue.then(() => this.runOne(work))
    this.queue = next.catch(() => undefined)
    return next
  }

  private async runOne<T>(work: () => Promise<T>): Promise<T> {
    // The fakes' state is their own data fields; a method a test replaced on the instance is not state.
    const before = this.fakes.map((fake) => structuredClone(Object.fromEntries(Object.entries(fake).filter(([, value]) => typeof value !== 'function'))))
    this.active = true
    try {
      return await work()
    } catch (error) {
      this.fakes.forEach((fake, i) => Object.assign(fake, before[i]))
      throw error
    } finally {
      this.active = false
    }
  }
}
