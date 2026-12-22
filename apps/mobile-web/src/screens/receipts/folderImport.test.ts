import { expect, it, vi } from 'vitest'
import { folderPause, inspectFolder, runFolder, folderSummary } from './folderImport'

it('accounts for 47 files across stop, reload, repeat and two damaged originals', async () => {
  const valid = Array.from({ length: 40 }, (_, i) => new File(['%PDF-1.4 ' + i], 'same.pdf', { type: 'application/pdf' }))
  const files = [...valid, ...valid.slice(1, 4).map(file => new File([file], 'renamed.pdf')),
    new File(['bad'], 'bad.pdf'), new File(['other'], 'other.pdf'), new File(['a'], 'one.exe'), new File(['b'], 'two.txt')]
  const items = await inspectFolder(files)
  expect(folderSummary(items)).toMatchObject({ excluded: 2, duplicate: 3, open: 42, fields: 0 })
  const completed = new Map<string, string>()
  const read = vi.fn(async (file: File) => {
    if (file.name !== 'same.pdf') throw Error('damaged')
    return { id: String(read.mock.calls.length), fields: 2 }
  })
  await runFolder(items, read, entry => { if (entry.id) completed.set(entry.key, entry.id) }, () => completed.size >= 17)
  expect(folderSummary(items)).toMatchObject({ recognized: 17, open: 25 })
  const next = await inspectFolder(files, key => {
    const id = completed.get(key)
    return id ? { id, fields: 2 } : undefined
  })
  await runFolder(next, read, () => {}, () => false)
  expect(read).toHaveBeenCalledTimes(42)
  expect(folderSummary(next)).toMatchObject({ recognized: 40, duplicate: 3, failed: 2, excluded: 2, open: 0, fields: 80 })
  await runFolder(next, read, () => {}, () => false)
  expect(read).toHaveBeenCalledTimes(44)
})

it('waits before file 16, observes the longer upload window and leaves paused files open',async()=>{
  const now=1000000
  const queue=Array.from({length:15},(_,i)=>now-15000+i*1000)
  expect(folderPause(queue,now)).toBeGreaterThanOrEqual(45000)
  expect(folderPause(queue,now+60000)).toBe(0)
  expect(folderPause(Array.from({length:60},()=>now-80000),now)).toBeGreaterThanOrEqual(520000)
  const items=await inspectFolder([new File(['test'],'one.pdf')])
  const send=vi.fn()
  await runFolder(items,send,vi.fn(),()=>false,async()=>false)
  expect(send).not.toHaveBeenCalled()
  expect(items[0]!.state).toBe('open')
})
