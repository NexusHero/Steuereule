import { expect, it } from 'vitest'
import { CaseWrites } from '../src/common/case-writes.js'
import { inProcessKeyedLock } from '../src/common/keyed-lock.js'

it('a concurrent edit during upload cannot promote the uploading tab to a new baseline', async () => {
  let current = 'initial'
  const writes = new CaseWrites(inProcessKeyedLock(), {
    current: async () => current,
    advance: async (_, revision) => { current = revision },
  })
  const upload = await writes.write('owner', async () => {
    await writes.write('owner', async () => 'edit')
    return 'receipt'
  }, revision => expect(revision).toBe('initial'), true)
  expect(upload.result).toBe('receipt')
  expect(current).not.toBe('initial')
  expect(upload.revision).toBeUndefined()
})
