import { randomUUID } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import { KEYED_LOCK, type KeyedLock } from './keyed-lock.js'
import { RevisionStore } from './revision-store.js'

/** One shared order for app and assistant writes. A successful response carries the
 * revision of its own commit, never a later writer's token read after unlocking. */
@Injectable()
export class CaseWrites {
  constructor(
    @Inject(KEYED_LOCK) private readonly lock: KeyedLock,
    @Inject(RevisionStore) private readonly store: RevisionStore,
  ) {}

  current(owner: string) {
    return this.store.current(owner)
  }

  private async advance(owner: string) {
    const revision = randomUUID()
    await this.store.advance(owner, revision)
    return revision
  }

  async write<T>(owner: string, work: () => Promise<T>, check?: (current: string) => void | 'preserve-baseline', external = false) {
    const key = 'case-revision:' + owner
    if (external) {
      // Append-only uploads and external services have their own acceptance rules.
      // No pool connection or account lock while a client streams a document.
      const baseline = await this.current(owner)
      const preserveBaseline = check?.(baseline) === 'preserve-baseline'
      const result = await work()
      const revision = await this.lock.withLock(key, async () => {
        const unchanged = baseline === await this.current(owner)
        const next = await this.advance(owner)
        // Keep the tab on its old baseline if another writer committed during the upload.
        return unchanged && !preserveBaseline ? next : undefined
      })
      return { result, revision }
    }
    return this.lock.withLock(key, async () => {
      if (check) check(await this.current(owner))
      const result = await work()
      return { result, revision: await this.advance(owner) }
    })
  }
}
