// Two Cloud SQL instances both appear as `localhost` in their connection URLs; the instance is in the `host`
// query parameter. The boot check that looks the keystore login up on the tax-data server must not take them
// for one server (security audit of 2026-12-02).
import { describe, expect, it } from 'vitest'
import { sameServer } from '../../src/config/assert-database-role.js'

describe('sameServer', () => {
  it('is the same server for two databases on one host and port', () => {
    expect(sameServer('postgresql://a:x@db:5432/steuereule', 'postgresql://b:y@db/steuereule_keystore')).toBe(true)
  })

  it('is not the same server for another host or another port', () => {
    expect(sameServer('postgresql://a:x@db:5432/steuereule', 'postgresql://a:x@keys:5432/steuereule')).toBe(false)
    expect(sameServer('postgresql://a:x@db:5432/steuereule', 'postgresql://a:x@db:5433/steuereule')).toBe(false)
  })

  it('is not the same server for two Cloud SQL instances behind localhost', () => {
    const taxData = 'postgresql://app:x@localhost/steuereule?host=/cloudsql/project:europe-west3:tax-data'
    const keystore = 'postgresql://keys:y@localhost/keystore?host=/cloudsql/project:europe-west3:keystore'
    expect(sameServer(taxData, keystore)).toBe(false)
    expect(sameServer(taxData, 'postgresql://other:z@localhost/other?host=/cloudsql/project:europe-west3:tax-data')).toBe(true)
  })
})
