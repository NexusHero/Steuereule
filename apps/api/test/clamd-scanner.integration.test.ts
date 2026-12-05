// ADR-0124: the real clamd of docker-compose.yml (`clamav`, started in CI by .github/actions/start-receipt-services).
// The EICAR test file is the agreed harmless sample every scanner reports; it is put together here at run time so
// the repository itself holds no copy a scanner on a developer's machine would flag.
import { describe, expect, it } from 'vitest'
import { ClamdScanner } from '../src/malware-scan/clamd-scanner.js'
import { resolveClamdConfig } from '../src/malware-scan/malware-scan-config.js'

const EICAR = Buffer.from(['X5O!P%@AP[4\\PZX54(P^)7CC)7}$', 'EICAR-STANDARD-ANTIVIRUS-TEST-FILE', '!$H+H*'].join(''))

describe('clamd (ADR-0124)', () => {
  const scanner = new ClamdScanner(resolveClamdConfig())

  it('reports the EICAR test file', async () => {
    const verdict = await scanner.scan(EICAR)
    expect(verdict.clean).toBe(false)
  })

  it('passes an ordinary PDF', async () => {
    await expect(scanner.scan(Buffer.from('%PDF-1.7\n1 0 obj << /Type /Catalog >> endobj\n%%EOF\n'))).resolves.toEqual({ clean: true })
  })
})
