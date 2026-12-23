import { AsyncLocalStorage } from 'node:async_hooks'
import { createHash } from 'node:crypto'
import type { BetterAuthOptions, DBAdapter, DBTransactionAdapter, Where } from 'better-auth'

/**
 * Session tokens at rest (audit 2026-12-02). A session token is a bearer credential: whoever reads the `Session`
 * table (a backup, a read replica, an injection, an operator) could otherwise use every live session. better-auth
 * 1.7.27 has no option to hash it (its `verification.storeIdentifier` covers verification rows only), so the table
 * is written and read through this thin wrapper around the Prisma adapter: the column holds `sha256:<hex>` of the
 * token, and better-auth keeps working with the raw token that only the cookie (and, for a device, the response of
 * `/device/token`) carries.
 *
 * What better-auth sees:
 *  - `create` returns the raw token it generated, so the cookie and the device response carry the raw one;
 *  - a lookup `where token = <raw>` is turned into `where token = sha256(raw)`, and the row it returns carries
 *    the raw token again, so a refresh, an update or a delete by `session.token` finds the row;
 *  - a row read some other way (the session list) carries the stored form. A stored form passes through a later
 *    `where token = …` unchanged, so `deleteSession(listed.token)` works; and a row the same request already
 *    resolved by its raw token (the current session) carries the raw one, which keeps better-auth's
 *    `session.token !== current.token` comparisons right (`revoke-other-sessions` must not end the current session).
 * A raw token never contains `:`, so the stored form cannot be mistaken for one. Any other operator on `token` than
 * equals / in is refused loudly: a better-auth release that changes how it looks sessions up must fail a test, not
 * silently stop matching (`test/session-token-at-rest.test.ts` runs the product's options against this adapter).
 */
export const SESSION_TOKEN_HASH_PREFIX = 'sha256:'

export function hashSessionToken(token: string): string {
  return `${SESSION_TOKEN_HASH_PREFIX}${createHash('sha256').update(token).digest('hex')}`
}

const STORED_FORM = /^sha256:[0-9a-f]{64}$/

export function isStoredSessionToken(value: string): boolean {
  return STORED_FORM.test(value)
}

/** Raw tokens a better-auth request has resolved, by stored form: lets a listing of the same request show the current one raw. */
const requestScope = new AsyncLocalStorage<Map<string, string>>()

/** Runs one better-auth request inside its own scope (the raw tokens it resolves are forgotten when it ends). */
export function runInSessionTokenScope<T>(work: () => Promise<T>): Promise<T> {
  return requestScope.run(new Map<string, string>(), work)
}

type Row = Record<string, unknown>
type Operator = NonNullable<Where['operator']>
const LOOKUP_OPERATORS: ReadonlySet<Operator | undefined> = new Set<Operator | undefined>([undefined, 'eq', 'ne', 'in', 'not_in'])

class SessionTokenLookups {
  private readonly raw = new Map<string, string>()

  toStored(value: string): string {
    if (isStoredSessionToken(value)) return value
    const stored = hashSessionToken(value)
    this.raw.set(stored, value)
    requestScope.getStore()?.set(stored, value)
    return stored
  }

  where(where: Where[] | undefined): Where[] | undefined {
    return where?.map((clause) => {
      if (clause.field !== 'token') return clause
      if (!LOOKUP_OPERATORS.has(clause.operator)) {
        throw new Error(`Session tokens are stored hashed: the "${clause.operator}" lookup on session.token is not supported (see hashed-session-token-adapter.ts).`)
      }
      if (typeof clause.value === 'string') return { ...clause, value: this.toStored(clause.value) }
      if (Array.isArray(clause.value)) return { ...clause, value: (clause.value as unknown[]).map((v) => (typeof v === 'string' ? this.toStored(v) : v)) as typeof clause.value }
      return clause
    })
  }

  row<T>(row: T): T {
    if (row === null || typeof row !== 'object') return row
    const token = (row as Row).token
    if (typeof token !== 'string') return row
    const raw = this.raw.get(token) ?? requestScope.getStore()?.get(token)
    return raw === undefined ? row : ({ ...row, token: raw } as T)
  }
}

type Operations = Pick<DBAdapter, 'create' | 'findOne' | 'findMany' | 'count' | 'update' | 'updateMany' | 'delete' | 'deleteMany' | 'consumeOne' | 'incrementOne'>

function wrapOperations<A extends Operations>(adapter: A): A {
  const isSession = (model: string) => model === 'session'
  const wrapped: Operations = {
    create: async (input) => {
      if (!isSession(input.model)) return adapter.create(input)
      const lookups = new SessionTokenLookups()
      const data = input.data as Row
      const stored = typeof data.token === 'string' ? { ...data, token: lookups.toStored(data.token) } : data
      return lookups.row(await adapter.create({ ...input, data: stored as typeof input.data }))
    },
    findOne: async (input) => {
      if (!isSession(input.model)) return adapter.findOne(input)
      const lookups = new SessionTokenLookups()
      return lookups.row(await adapter.findOne({ ...input, where: lookups.where(input.where)! }))
    },
    findMany: async <T>(input: Parameters<Operations['findMany']>[0]): Promise<T[]> => {
      if (!isSession(input.model)) return adapter.findMany<T>(input)
      const lookups = new SessionTokenLookups()
      const rows = await adapter.findMany<T>({ ...input, where: lookups.where(input.where) })
      return rows.map((row) => lookups.row(row))
    },
    count: async (input) => {
      if (!isSession(input.model)) return adapter.count(input)
      return adapter.count({ ...input, where: new SessionTokenLookups().where(input.where) })
    },
    update: async (input) => {
      if (!isSession(input.model)) return adapter.update(input)
      const lookups = new SessionTokenLookups()
      return lookups.row(await adapter.update({ ...input, where: lookups.where(input.where)!, update: storedUpdate(lookups, input.update) }))
    },
    updateMany: async (input) => {
      if (!isSession(input.model)) return adapter.updateMany(input)
      const lookups = new SessionTokenLookups()
      return adapter.updateMany({ ...input, where: lookups.where(input.where)!, update: storedUpdate(lookups, input.update) })
    },
    delete: async (input) => {
      if (!isSession(input.model)) return adapter.delete(input)
      return adapter.delete({ ...input, where: new SessionTokenLookups().where(input.where)! })
    },
    deleteMany: async (input) => {
      if (!isSession(input.model)) return adapter.deleteMany(input)
      return adapter.deleteMany({ ...input, where: new SessionTokenLookups().where(input.where)! })
    },
    consumeOne: async (input) => {
      if (!isSession(input.model)) return adapter.consumeOne(input)
      const lookups = new SessionTokenLookups()
      return lookups.row(await adapter.consumeOne({ ...input, where: lookups.where(input.where)! }))
    },
    incrementOne: async (input) => {
      if (!isSession(input.model)) return adapter.incrementOne(input)
      const lookups = new SessionTokenLookups()
      return lookups.row(await adapter.incrementOne({ ...input, where: lookups.where(input.where)! }))
    },
  }
  return { ...adapter, ...wrapped }
}

function storedUpdate(lookups: SessionTokenLookups, update: Record<string, unknown>): Record<string, unknown> {
  return typeof update.token === 'string' ? { ...update, token: lookups.toStored(update.token) } : update
}

export type AdapterFactory = (options: BetterAuthOptions) => DBAdapter<BetterAuthOptions>

/** The adapter factory with the session token column held hashed; every other model passes through untouched. */
export function withHashedSessionTokens(factory: AdapterFactory): AdapterFactory {
  return (options) => {
    const adapter = factory(options)
    const wrapped = wrapOperations(adapter)
    return {
      ...wrapped,
      transaction: <R>(callback: (trx: DBTransactionAdapter<BetterAuthOptions>) => Promise<R>) => adapter.transaction((trx) => callback(wrapOperations(trx) as DBTransactionAdapter<BetterAuthOptions>)),
    }
  }
}
