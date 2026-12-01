import { describe, expect, it } from 'vitest'
import { at, childrenNamed, parseXml, textAt, XmlError } from './xml'

// The strict XML reader behind CAMT import and the tests of our own XML files.

describe('parseXml', () => {
  it('reads elements, attributes, namespaces, entities, CDATA and comments', () => {
    const root = parseXml('﻿<?xml version="1.0"?><!-- c --><a:Doc xmlns:a="urn:x" k=\'v &amp; w\'><a:B>x &lt; y &#65;&#x42;</a:B><C/><C><![CDATA[<raw>]]></C></a:Doc>')
    expect(root).toMatchObject({ qname: 'a:Doc', name: 'Doc', attrs: { 'xmlns:a': 'urn:x', k: 'v & w' } })
    expect(textAt(root, 'B')).toBe('x < y AB')
    expect(childrenNamed(root, 'C').map((c) => c.text)).toEqual(['', '<raw>'])
    expect(at(root, 'B/Missing')).toBeNull()
    expect(at(null, 'B')).toBeNull()
  })

  // CodeQL #131: attribute names come from an uploaded file; `__proto__` must stay an attribute,
  // never become the prototype of the attribute map.
  it('keeps attributes named like Object members as plain attributes', () => {
    const root = parseXml('<x __proto__="p" constructor="c" toString="t"/>')
    expect(Object.getPrototypeOf(root.attrs)).toBe(Object.prototype)
    expect(Object.keys(root.attrs)).toEqual(['__proto__', 'constructor', 'toString'])
    expect(Object.getOwnPropertyDescriptor(root.attrs, '__proto__')?.value).toBe('p')
    expect(root.attrs.constructor).toBe('c')
    expect(parseXml('<x a="1" a="2"/>').attrs).toEqual({ a: '2' })
  })

  it('refuses unsafe or broken documents', () => {
    for (const bad of [
      '<!DOCTYPE x><x/>',
      '<x>&ext;</x>',
      '<x><y></x>',
      '<x>',
      '<x/><y/>',
      'text<x/>',
      '<x/>tail',
      '<x><!-- open</x>',
      '<?xml',
      '<x><![CDATA[open</x>',
      '<x a="1',
      '<x></',
      '< />',
      '<![CDATA[x]]>',
    ]) expect(() => parseXml(bad), bad).toThrow(XmlError)
  })

  it('caps nesting depth', () => {
    expect(() => parseXml('<a>'.repeat(70) + '</a>'.repeat(70))).toThrow(/verschachtelt/)
  })
})

describe('attributes are read in one pass', () => {
  it('reads double- and single-quoted attributes and stops at a broken one', () => {
    const root = parseXml(`<a x="1" y = '2' z="3"/>`)
    expect(root.attrs).toEqual({ x: '1', y: '2', z: '3' })
    expect(parseXml(`<a x="1" broken/>`).attrs).toEqual({ x: '1' })
  })

  it('does not stall on a long tag', () => {
    const started = Date.now()
    expect(() => parseXml(`<a ${'b'.repeat(100_000)}=/>`)).not.toThrow()
    expect(Date.now() - started).toBeLessThan(500)
  })
})
