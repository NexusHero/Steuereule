// In-memory fake of the owl's recorded effect: append-only, as the real table is (ADR-0004).
import type { OwlEffectRecord, OwlEffectRepository } from '../../src/owl-effect/owl-effect.repository.js'

export class FakeOwlEffectRepository implements OwlEffectRepository {
  readonly rows: OwlEffectRecord[] = []

  append(records: readonly OwlEffectRecord[]): Promise<void> {
    this.rows.push(...records)
    return Promise.resolve()
  }

  removeForAction(userId: string, actionId: string): Promise<void> {
    const kept = this.rows.filter((r) => !(r.userId === userId && r.actionId === actionId))
    this.rows.splice(0, this.rows.length, ...kept)
    return Promise.resolve()
  }

  listForUser(userId: string): Promise<readonly OwlEffectRecord[]> {
    return Promise.resolve(this.rows.filter((r) => r.userId === userId).sort((a, b) => a.confirmedOn.localeCompare(b.confirmedOn)))
  }
}
