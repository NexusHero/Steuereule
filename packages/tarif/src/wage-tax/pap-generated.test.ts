// The generated PAP classes are what the compiler makes of the BMF pseudocode as published: the committed files in
// generated/ must equal a fresh translation of the committed XML, and the compiler must refuse what it cannot
// translate faithfully. After a new or changed pseudocode: node packages/tarif/scripts/generate-wage-tax.mjs.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { compilePap, parsePapXml, translateExpression } from './pap-compiler'
import { WAGE_TAX_YEARS } from './wage-tax'

interface ManifestEntry {
  readonly name: string
  readonly year: number
  readonly file: string
  readonly sha256: string
}
const XML_DIR = new URL('../__fixtures__/bmf-pap-xml/', import.meta.url)
const manifest = JSON.parse(readFileSync(new URL('manifest.json', XML_DIR), 'utf8')) as { readonly pseudocodes: readonly ManifestEntry[] }

describe('generated PAP — one class per published pseudocode', () => {
  it('every wage tax year has a pseudocode, and every pseudocode a wage tax year', () => {
    expect(manifest.pseudocodes.map((e) => e.year).sort()).toEqual([...WAGE_TAX_YEARS].sort())
  })

  for (const entry of manifest.pseudocodes) {
    it(`generated/${entry.name}.ts is the translation of ${entry.file} as published`, () => {
      const bytes = readFileSync(new URL(entry.file, XML_DIR))
      const sha256 = createHash('sha256').update(bytes).digest('hex')
      expect(sha256).toBe(entry.sha256)
      const committed = readFileSync(new URL(`./generated/${entry.name}.ts`, import.meta.url), 'utf8')
      expect(committed).toBe(compilePap({ xml: bytes.toString('utf8'), file: entry.file, sha256 }))
    })
  }
})

describe('PAP compiler — translates the pseudocode language and refuses anything else', () => {
  const names = { fields: new Set(['ZVE', 'J', 'STKL']), constants: new Set(['ZAHL1', 'TAB1']), arrays: new Set(['TAB1']), methods: new Set(['MPARA']) }

  it('fields become members, constants stay, == becomes ===, a table index is checked', () => {
    expect(translateExpression('ZVE= ZVE.add (ZAHL1)', names)).toBe('this.ZVE = this.ZVE.add(ZAHL1)')
    expect(translateExpression('STKL == 3', names)).toBe('this.STKL === 3')
    expect(translateExpression('STKL != 3', names)).toBe('this.STKL !== 3')
    expect(translateExpression('ZVE= TAB1[J]', names)).toBe('this.ZVE = at(TAB1, this.J)')
    expect(translateExpression('ZVE.compareTo (ZAHL1) == -1', names)).toBe('this.ZVE.compareTo(ZAHL1) === -1')
    expect(translateExpression('{BigDecimal.ZERO, BigDecimal.valueOf( 0.4)}', names)).toBe('[BigDecimal.ZERO, BigDecimal.valueOf(0.4)]')
    expect(translateExpression('ZVE = new BigDecimal(12096)', names)).toBe('this.ZVE = BigDecimal.valueOf(12096)')
  })

  it('refuses a name not declared, a BigDecimal method not implemented and new BigDecimal of a fraction', () => {
    expect(() => translateExpression('ZVE = UNKNOWN', names)).toThrow(/not declared/)
    expect(() => translateExpression('ZVE = ZVE.pow(2)', names)).toThrow(/not implemented/)
    expect(() => translateExpression('ZVE = new BigDecimal(0.1)', names)).toThrow(/unsupported constructor/)
    expect(() => translateExpression('ZVE = ZVE # 1', names)).toThrow(/cannot read/)
  })

  it('refuses malformed XML and unknown statements', () => {
    expect(() => parsePapXml('<PAP name="Lohnsteuer2026"><METHODS></PAP>')).toThrow(/closes/)
    expect(() => parsePapXml('<PAP name="x">text</PAP>')).toThrow(/unexpected text/)
    expect(() => parsePapXml('<A/><B/>')).toThrow(/one <PAP>/)
    // Attributes: spaces around `=` are XML, a `>` inside a value is text; anything else in a tag is refused.
    expect(parsePapXml('<PAP name = "a>b" ><X v="1"/></PAP>')).toEqual({ tag: 'PAP', attrs: { name: 'a>b' }, children: [{ tag: 'X', attrs: { v: '1' }, children: [] }] })
    expect(() => parsePapXml('<PAP name="x" junk></PAP>')).toThrow(new SyntaxError('<PAP>: malformed attribute near "junk"'))
    expect(() => parsePapXml('<PAP name=x></PAP>')).toThrow(new SyntaxError('<PAP>: the value of name is not quoted'))
    expect(() => parsePapXml('<PAP a="1"b="2"></PAP>')).toThrow(new SyntaxError('<PAP>: attributes must be separated by space'))
    expect(() => parsePapXml('<PAP name="x"></PAP x="1">')).toThrow(new SyntaxError('</PAP> with attributes'))
    expect(() => parsePapXml('<PAP name="x"><1/></PAP>')).toThrow(new SyntaxError('malformed tag near "<1/></PAP>"'))
    expect(() => parsePapXml('<PAP name="x></PAP>')).toThrow(new SyntaxError('<PAP>: a quoted value is not closed'))
    expect(() => parsePapXml('<PAP name="x"')).toThrow(new SyntaxError('<PAP> is not ended by >'))
    // Linear in the length: a long tag that never ends is refused at once, not after trying every split.
    const started = performance.now()
    expect(() => parsePapXml(`<PAP${' a'.repeat(200_000)}`)).toThrow(/is not ended by >/)
    expect(performance.now() - started).toBeLessThan(1000)
    // Comments are dropped whole; one left open is refused, not half-read.
    expect(parsePapXml('<!-- a --><PAP name="x"><!-- b <!-- c --></PAP>')).toEqual({ tag: 'PAP', attrs: { name: 'x' }, children: [] })
    expect(() => parsePapXml('<PAP name="x"><!-- open</PAP>')).toThrow(new SyntaxError('unterminated comment in the PAP'))
    const pap = (body: string) =>
      `<PAP name="Lohnsteuer2099"><!-- Stand: 2098-10-01 12:00 --><VARIABLES><INPUTS><INPUT name="STKL" type="int"/></INPUTS></VARIABLES><CONSTANTS/><METHODS><MAIN>${body}</MAIN></METHODS></PAP>`
    expect(compilePap({ xml: pap('<EVAL exec="STKL = 1"/>'), file: 'x.xml', sha256: '0' })).toContain('this.STKL = 1')
    expect(() => compilePap({ xml: pap('<LOOP/>'), file: 'x.xml', sha256: '0' })).toThrow(/unknown statement/)
    expect(() => compilePap({ xml: pap('<EXECUTE method="NOPE"/>'), file: 'x.xml', sha256: '0' })).toThrow(/unknown method/)
    expect(() => compilePap({ xml: pap('<IF expr="STKL == 1"><ELSE/></IF>'), file: 'x.xml', sha256: '0' })).toThrow(/THEN/)
    expect(() => compilePap({ xml: pap('').replace('<!-- Stand: 2098-10-01 12:00 -->', ''), file: 'x.xml', sha256: '0' })).toThrow(/Stand/)
  })
})
