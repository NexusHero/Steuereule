// node --test scripts/ci/bmf-pap-watch.test.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compare, listedPseudocodes, report } from './bmf-pap-watch.mjs'

const known = [
  { name: 'Lohnsteuer2025', sha256: 'aaa', stand: '2025-09-17 13:05' },
  { name: 'Lohnsteuer2026', sha256: 'bbb', stand: '2025-10-23 12:40' },
]

test('listedPseudocodes reads the names the index page links to, once each', () => {
  const html = '<a href="/javax.faces.resource/daten/xmls/Lohnsteuer2026.xml.xhtml">x</a> <a href="daten/xmls/Lohnsteuer2027.xml.xhtml"></a> daten/xmls/Lohnsteuer2026.xml.xhtml'
  assert.deepEqual(listedPseudocodes(html), ['Lohnsteuer2026', 'Lohnsteuer2027'])
})

test('nothing to report when the listed files are the known ones, unchanged', () => {
  const fetched = { Lohnsteuer2025: { sha256: 'aaa', stand: '2025-09-17 13:05' }, Lohnsteuer2026: { sha256: 'bbb', stand: '2025-10-23 12:40' } }
  assert.deepEqual(compare(known, ['Lohnsteuer2025', 'Lohnsteuer2026'], fetched), { added: [], changed: [], unreachable: [] })
})

test('a new year and a changed file are reported; a known year no longer listed is not a finding', () => {
  const fetched = { Lohnsteuer2026: { sha256: 'ccc', stand: '2026-01-15 09:00' }, Lohnsteuer2027: { sha256: 'ddd', stand: '2026-10-08 10:00' } }
  assert.deepEqual(compare(known, ['Lohnsteuer2026', 'Lohnsteuer2027'], fetched), {
    added: [{ name: 'Lohnsteuer2027', stand: '2026-10-08 10:00' }],
    changed: [{ name: 'Lohnsteuer2026', stand: '2026-01-15 09:00', knownStand: '2025-10-23 12:40' }],
    unreachable: [],
  })
})

test('a listed file that could not be read is reported as unreachable, not as unchanged', () => {
  assert.deepEqual(compare(known, ['Lohnsteuer2026'], {}).unreachable, ['Lohnsteuer2026'])
})

test('the report says what to do for a new year and for a change', () => {
  const text = report({ added: [{ name: 'Lohnsteuer2027', stand: 's' }], changed: [{ name: 'Lohnsteuer2026', stand: 't', knownStand: 'u' }], unreachable: [] })
  assert.match(text, /Lohnsteuer2027/)
  assert.match(text, /tax-years\.ts/)
  assert.match(text, /Lohnsteuer2026.*u.*t/s)
})
