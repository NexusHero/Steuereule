// The key-by-key merge of the fact objects of a business (WEB-30/WEB-31). The keys come from the
// request body (CodeQL #126, #127): they are data, never a way to reach the prototype.
import { describe, expect, it } from 'vitest'
import { mergeFacts } from '../src/business/business-helpers.js'

describe('mergeFacts', () => {
  it('replaces a key in the patch, removes one set to null and keeps one left out', () => {
    expect(JSON.parse(mergeFacts('{"a":1,"b":2,"c":3}', { a: 10, b: null, d: 4, e: undefined }))).toEqual({ a: 10, c: 3, d: 4 })
    expect(JSON.parse(mergeFacts(null, { a: 1 }))).toEqual({ a: 1 })
    expect(JSON.parse(mergeFacts('not json', { a: 1 }))).toEqual({ a: 1 })
  })

  it('never stores a __proto__ key, from the patch or from what was stored', () => {
    const patch = JSON.parse('{"__proto__":{"polluted":true},"b":2}') as object
    expect(mergeFacts('{"__proto__":{"x":1},"a":1}', patch)).toBe('{"a":1,"b":2}')
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
  })

  it('treats constructor and other Object member names as ordinary keys', () => {
    expect(JSON.parse(mergeFacts('{"constructor":1}', { toString: 2, hasOwnProperty: 3 }))).toEqual({ constructor: 1, toString: 2, hasOwnProperty: 3 })
    expect(JSON.parse(mergeFacts('{"constructor":1}', { constructor: null }))).toEqual({})
  })
})
