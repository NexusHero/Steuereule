#!/usr/bin/env node
// Writes src/wage-tax/generated/<name>.ts for every BMF pseudocode in src/__fixtures__/bmf-pap-xml/manifest.json,
// translated by src/wage-tax/pap-compiler.ts. Run after adding or replacing a pseudocode:
//
//   node packages/tarif/scripts/generate-wage-tax.mjs
//
// pap-generated.test.ts fails while a committed file differs from what this writes.
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { compilePap } from '../src/wage-tax/pap-compiler.ts'

const DIR = new URL('../src/__fixtures__/bmf-pap-xml/', import.meta.url)
const OUT = new URL('../src/wage-tax/generated/', import.meta.url)
const manifest = JSON.parse(readFileSync(new URL('manifest.json', DIR), 'utf8'))

for (const entry of manifest.pseudocodes) {
  const bytes = readFileSync(new URL(entry.file, DIR))
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  if (sha256 !== entry.sha256) throw new Error(`${entry.file}: checksum differs from manifest.json`)
  const code = compilePap({ xml: bytes.toString('utf8'), file: entry.file, sha256 })
  writeFileSync(new URL(`${entry.name}.ts`, OUT), code)
  console.log(`[wage-tax] ${entry.name}.ts written`)
}
