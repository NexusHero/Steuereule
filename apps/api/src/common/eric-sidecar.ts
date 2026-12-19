import { execFile } from 'node:child_process'

// Node's process error also contains the command and stderr. Keep only the status.
class EricAdapterError extends Error {
  constructor(readonly code?: number | string | null, readonly killed?: boolean, readonly signal?: NodeJS.Signals | null) {
    super('ERiC adapter failed')
  }
}

/** One shell-free, bounded process boundary for the operator's ERiC adapters. Only stdin carries case data. */
export function runEric(cli: string, args: string[], input: string, options: {
  timeout: number; maxBuffer: number; certificate?: { path: string; pin: string }
}): Promise<string> {
  const { timeout, maxBuffer, certificate } = options
  const env = {
    PATH: process.env.PATH ?? '',
    ...(certificate ? { ERIC_CERT_PATH: certificate.path, ERIC_CERT_PIN: certificate.pin } : {}),
  }
  return new Promise((resolve, reject) => {
    const child = execFile(cli, args, { timeout, maxBuffer, env }, (err, output) => {
      if (!err) resolve(String(output))
      else reject(new EricAdapterError(err.code, err.killed, err.signal))
    })
    child.stdin?.on('error', () => reject(new EricAdapterError('STDIN')))
    child.stdin?.end(input)
  })
}
