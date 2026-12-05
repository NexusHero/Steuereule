// ADR-0124: the INSTREAM exchange with clamd, against an in-process server that speaks its protocol. The real clamd
// answers the same exchange in clamd-scanner.integration.test.ts.
import { createServer, type AddressInfo, type Server, type Socket } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { ClamdScanner } from '../src/malware-scan/clamd-scanner.js'
import { MalwareScannerUnavailableError } from '../src/malware-scan/malware-scanner.js'

/** Reads `zINSTREAM\0` and the length-prefixed chunks, then answers with `reply(streamed bytes)`. */
function fakeClamd(reply: (streamed: Buffer) => string | null): Promise<{ server: Server; port: number; commands: string[] }> {
  const commands: string[] = []
  const server = createServer((socket: Socket) => {
    let buffered = Buffer.alloc(0)
    let command: string | undefined
    const chunks: Buffer[] = []
    socket.on('data', (data) => {
      buffered = Buffer.concat([buffered, data])
      if (command === undefined) {
        const end = buffered.indexOf(0)
        if (end === -1) return
        command = buffered.subarray(0, end).toString()
        commands.push(command)
        buffered = buffered.subarray(end + 1)
      }
      while (buffered.length >= 4) {
        const length = buffered.readUInt32BE(0)
        if (length === 0) {
          const answer = reply(Buffer.concat(chunks))
          if (answer !== null) socket.end(`${answer}\0`)
          return
        }
        if (buffered.length < 4 + length) return
        chunks.push(buffered.subarray(4, 4 + length))
        buffered = buffered.subarray(4 + length)
      }
    })
  })
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, port: (server.address() as AddressInfo).port, commands })))
}

let open: Server | undefined
afterEach(async () => {
  await new Promise<void>((resolve) => (open ? open.close(() => resolve()) : resolve()))
  open = undefined
})

describe('ClamdScanner (ADR-0124)', () => {
  it('streams the whole file in chunks and reads a clean verdict', async () => {
    let seen: Buffer = Buffer.alloc(0)
    const clamd = await fakeClamd((streamed) => ((seen = streamed), 'stream: OK'))
    open = clamd.server
    const file = Buffer.alloc(200 * 1024, 7)
    await expect(new ClamdScanner({ host: '127.0.0.1', port: clamd.port, timeoutMs: 5000 }).scan(file)).resolves.toEqual({ clean: true })
    expect(clamd.commands).toEqual(['zINSTREAM'])
    expect(seen.equals(file)).toBe(true)
  })

  it('reads a finding with its signature name', async () => {
    const clamd = await fakeClamd(() => 'stream: Win.Test.EICAR_HDB-1 FOUND')
    open = clamd.server
    await expect(new ClamdScanner({ host: '127.0.0.1', port: clamd.port, timeoutMs: 5000 }).scan(Buffer.from('x'))).resolves.toEqual({ clean: false, signature: 'Win.Test.EICAR_HDB-1' })
  })

  it('gives no verdict on an error reply, such as a file over the stream limit', async () => {
    const clamd = await fakeClamd(() => 'INSTREAM size limit exceeded. ERROR')
    open = clamd.server
    await expect(new ClamdScanner({ host: '127.0.0.1', port: clamd.port, timeoutMs: 5000 }).scan(Buffer.from('x'))).rejects.toBeInstanceOf(MalwareScannerUnavailableError)
  })

  it('gives no verdict when clamd does not answer in time', async () => {
    const clamd = await fakeClamd(() => null)
    open = clamd.server
    await expect(new ClamdScanner({ host: '127.0.0.1', port: clamd.port, timeoutMs: 200 }).scan(Buffer.from('x'))).rejects.toThrow(/did not answer/)
  })

  it('gives no verdict when nothing listens', async () => {
    const clamd = await fakeClamd(() => 'stream: OK')
    const port = clamd.port
    await new Promise<void>((resolve) => clamd.server.close(() => resolve()))
    await expect(new ClamdScanner({ host: '127.0.0.1', port, timeoutMs: 2000 }).scan(Buffer.from('x'))).rejects.toThrow(/not reachable/)
  })
})
