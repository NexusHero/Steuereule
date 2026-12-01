// CodeQL #132, #133: the nightly evaluation wrote its report under a fixed name in the shared temp
// directory, which another local user could have created first (as a link to a file of yours).
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { reportDirectory } from '../scripts/ai-eval/report-dir.js'

describe('the ai-eval report directory', () => {
  it('is a fresh directory only this user can open when none is configured', async () => {
    const first = await reportDirectory(undefined)
    const second = await reportDirectory(undefined)
    try {
      expect(first).not.toBe(second)
      for (const dir of [first, second]) {
        expect(dir.startsWith(join(tmpdir(), 'ai-eval-'))).toBe(true)
        expect((await stat(dir)).mode & 0o777).toBe(0o700)
      }
    } finally {
      await rm(first, { recursive: true, force: true })
      await rm(second, { recursive: true, force: true })
    }
  })

  it('is the configured one when CI names it (AI_EVAL_REPORT_DIR)', async () => {
    const configured = await mkdtemp(join(tmpdir(), 'configured-'))
    try {
      expect(await reportDirectory(configured)).toBe(configured)
      expect(await reportDirectory(join(configured, 'nested'))).toBe(join(configured, 'nested'))
      expect((await stat(join(configured, 'nested'))).isDirectory()).toBe(true)
    } finally {
      await rm(configured, { recursive: true, force: true })
    }
  })
})
