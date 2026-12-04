// Runs a command inside a service of the production compose stack (`docker compose exec`). The one place a gate
// reaches into the running image: the operator commands (ADR-0118 amendment 2026-12-04) have no route, only a shell.
import { spawnSync } from 'node:child_process'

export const COMPOSE_FILES = ['-f', 'docker-compose.yml', '-f', 'docker-compose.prod.yml']

/** The argv of `docker compose exec` for a service and a command; `-T`: no TTY, CI has none. */
export function composeExecArgs(service, command) {
  return ['compose', ...COMPOSE_FILES, 'exec', '-T', service, ...command]
}

/** Runs `command` in `service`; returns `{ status, stdout, stderr }` and never throws on a non-zero exit. */
export function execInStack(service, command, { cwd = process.cwd(), run = spawnSync } = {}) {
  const result = run('docker', composeExecArgs(service, command), { cwd, encoding: 'utf8' })
  return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' }
}

/** The last JSON line a command printed (the reminder run prints its counts as one JSON line), or null. */
export function lastJsonLine(stdout) {
  for (const line of stdout.trim().split('\n').toReversed()) {
    try {
      return JSON.parse(line)
    } catch {
      /* not the JSON line */
    }
  }
  return null
}
