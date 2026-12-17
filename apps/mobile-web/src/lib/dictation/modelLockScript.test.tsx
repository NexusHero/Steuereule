// scripts/dictation-model-lock.mjs writes what the Hugging Face API says into a TypeScript source
// (CodeQL #139). Only a size that is a whole number and a SHA-256 that is 64 hex digits may get there.
import { describe, expect, it } from 'vitest'
import { lockEntry, renderLock } from '../../../scripts/dictation-model-lock.mjs'

const SHA = 'a'.repeat(64)

describe('dictation-model-lock', () => {
  it('takes a listed file with its size and SHA-256', () => {
    expect(lockEntry('config.json', { path: 'config.json', size: 1234 }, SHA)).toEqual({ path: 'config.json', size: 1234, sha256: SHA })
  })

  it('refuses a size or a hash that is not plain data', () => {
    const injected = '0 }; globalThis.pwned = true; const x = { a: 0'
    expect(() => lockEntry('config.json', { path: 'config.json', size: injected }, SHA)).toThrow(/size/)
    expect(() => lockEntry('config.json', { path: 'config.json', size: -1 }, SHA)).toThrow(/size/)
    expect(() => lockEntry('config.json', { path: 'config.json', size: 1.5 }, SHA)).toThrow(/size/)
    expect(() => lockEntry('config.json', { path: 'config.json', size: 1 }, `${SHA}'`)).toThrow(/SHA-256/)
    expect(() => lockEntry('config.json', { path: 'config.json', size: 1 }, 'A'.repeat(64))).toThrow(/SHA-256/)
  })

  it('rejects unknown files, mismatched paths, unreasonable sizes and unchecked entries at render time', () => {
    const path = 'config.json'
    const repo = 'onnx-community/whisper-base'
    expect(() => lockEntry('../other', { path: '../other', size: 12 }, SHA)).toThrow(/path/)
    expect(() => lockEntry(path, { path: 'tokenizer.json', size: 12 }, SHA)).toThrow(/path/)
    expect(() => lockEntry(path, { path, size: 100_000_000 }, SHA)).toThrow(/size/)
    expect(() => renderLock(repo, 'abc123', [{ path, size: 1, sha256: 'unknown' }])).toThrow(/SHA-256/)
    expect(() => renderLock(repo, "abc123'", [])).toThrow(/revision/)
  })

  it('renders the lock from validated entries only', () => {
    const source = renderLock('onnx-community/whisper-base', 'abc123', [lockEntry('config.json', { path: 'config.json', size: 10 }, SHA)])
    expect(source).toContain("revision: 'abc123'")
    expect(source).toContain('totalBytes: 10,')
    expect(source).toContain(`"sha256": "${SHA}"`)
  })
})
