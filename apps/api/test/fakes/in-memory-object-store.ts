import type { ListObjectsOptions, ObjectPage, ObjectStore } from '../../src/storage/object-store.js'

/** The object store in memory, key-ordered like S3 and GCS; it passes the same contract test as both. */
export class InMemoryObjectStore implements ObjectStore {
  readonly objects = new Map<string, { body: Buffer; lastModified: Date }>()

  constructor(private readonly clock: () => Date = () => new Date()) {}

  async put(key: string, body: Buffer): Promise<void> {
    this.objects.set(key, { body: Buffer.from(body), lastModified: this.clock() })
  }

  async get(key: string): Promise<Buffer | null> {
    const object = this.objects.get(key)
    return object === undefined ? null : Buffer.from(object.body)
  }

  async delete(key: string): Promise<void> {
    this.objects.delete(key)
  }

  async list(options: ListObjectsOptions): Promise<ObjectPage> {
    const after = options.startAfter
    const keys = [...this.objects.keys()].sort().filter((key) => after === undefined || key > after)
    const page = keys.slice(0, options.pageSize)
    return {
      objects: page.map((key) => ({ key, lastModified: this.objects.get(key)!.lastModified })),
      truncated: keys.length > options.pageSize,
    }
  }
}
