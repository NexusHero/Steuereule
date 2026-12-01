import { mkdir, mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * Where the evaluation writes report.md and report.json: the directory CI names (AI_EVAL_REPORT_DIR, uploaded
 * as an artifact), created if missing, else a fresh directory only this user can open. Never a fixed name in
 * the shared temp directory, which another local user could have created first (CodeQL #132, #133).
 */
export async function reportDirectory(configured: string | undefined): Promise<string> {
  if (configured === undefined) return mkdtemp(join(tmpdir(), 'ai-eval-'))
  await mkdir(configured, { recursive: true })
  return configured
}
