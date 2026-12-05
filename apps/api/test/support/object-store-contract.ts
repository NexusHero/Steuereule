import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import type { ObjectStore } from '../../src/storage/object-store.js'

/**
 * What every ObjectStore promises (ADR-0123): the S3 adapter against MinIO, the GCS adapter against
 * fake-gcs-server and the in-memory fake all run it, so the adapters cannot drift apart.
 */
export function objectStoreContract(name: string, create: () => ObjectStore | Promise<ObjectStore>): void {
  describe(`ObjectStore contract: ${name}`, () => {
    const prefix = () => `contract-${randomUUID()}`

    it('gives back exactly the bytes it was given, binary included', async () => {
      const store = await create()
      const key = `${prefix()}/file`
      const body = Buffer.from([0x00, 0xff, 0x10, 0x80, ...Buffer.from('cipher')])
      await store.put(key, body)
      expect(await store.get(key)).toEqual(body)
    })

    it('answers null for a key that holds nothing', async () => {
      const store = await create()
      expect(await store.get(`${prefix()}/missing`)).toBeNull()
    })

    it('replaces an object written again under the same key', async () => {
      const store = await create()
      const key = `${prefix()}/file`
      await store.put(key, Buffer.from('first'))
      await store.put(key, Buffer.from('second'))
      expect((await store.get(key))?.toString()).toBe('second')
    })

    it('removes an object, and removing one that is not there is no error', async () => {
      const store = await create()
      const key = `${prefix()}/file`
      await store.put(key, Buffer.from('x'))
      await store.delete(key)
      expect(await store.get(key)).toBeNull()
      await expect(store.delete(key)).resolves.toBeUndefined()
    })

    it('lists every object across pages, each once, in key order, with the time it was written', async () => {
      const store = await create()
      const base = prefix()
      const keys = [`${base}/a`, `${base}/b`, `${base}/c`, `${base}/d`, `${base}/e`]
      const before = Date.now() - 60_000
      for (const key of keys) await store.put(key, Buffer.from(key))

      const seen: string[] = []
      let after: string | undefined = base
      for (;;) {
        const page = await store.list({ pageSize: 2, startAfter: after })
        expect(page.objects.length).toBeLessThanOrEqual(2)
        const mine = page.objects.filter((object) => object.key.startsWith(base))
        for (const object of mine) {
          seen.push(object.key)
          expect(object.lastModified.getTime()).toBeGreaterThan(before)
        }
        const last = page.objects.at(-1)?.key
        if (!page.truncated || last === undefined || !last.startsWith(base)) break
        after = last
      }
      expect(seen).toEqual(keys)
      for (const key of keys) await store.delete(key)
    })

    it('starts after the given position: not at the key itself, but at the keys it is a prefix of', async () => {
      const store = await create()
      const base = prefix()
      // A string prefix, the way the sweep's stored position is one (`ab` before `abc…`). Not `a` beside `a/b`: an
      // object and a "folder" of the same name cannot both exist in MinIO, and receipt keys never have that shape.
      const keys = [`${base}/a`, `${base}/ab`, `${base}/b`]
      for (const key of keys) await store.put(key, Buffer.from(key))
      const page = await store.list({ pageSize: 10, startAfter: `${base}/a` })
      expect(page.objects.map((object) => object.key).filter((key) => key.startsWith(base))).toEqual([`${base}/ab`, `${base}/b`])
      for (const key of keys) await store.delete(key)
    })
  })
}
