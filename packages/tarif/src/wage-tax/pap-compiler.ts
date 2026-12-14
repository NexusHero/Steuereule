/**
 * Translates the BMF pseudocode of the Programmablaufplan (PAP) for the Lohnsteuer into TypeScript, statement for
 * statement. The BMF publishes the PAP as XML pseudocode for exactly this purpose ("lässt sich problemlos in andere
 * prozedurale Programmiersprachen wie Java oder C übersetzen", bmf-steuerrechner.de, Service für Entwickler), so the
 * wage tax is the BMF's own algorithm and not a transcription by hand.
 *
 * The XML is a small language: variables (INPUT, OUTPUT, INTERNAL), CONSTANTS, METHODs of EVAL / EXECUTE / IF-THEN-ELSE,
 * and Java expressions on `java.math.BigDecimal`. The generated class keeps every name and runs on `./big-decimal`
 * with Java's semantics. Anything outside that language (a new tag, a name that is not declared, a method on
 * BigDecimal not implemented, `new BigDecimal` of a fraction, which Java reads in binary) throws here, so a new year's
 * pseudocode with a new construct fails the generation instead of being translated by a guess.
 *
 * Build-time only: `scripts/generate-wage-tax.mjs` writes the output to `generated/`, and `pap-generated.test.ts`
 * checks that the committed files are what this compiler makes of the committed XML.
 */

interface XmlNode {
  readonly tag: string
  readonly attrs: Readonly<Record<string, string>>
  readonly children: XmlNode[]
}

export interface PapSource {
  /** The pseudocode as published, e.g. the bytes of `Lohnsteuer2026.xml` read as UTF-8. */
  readonly xml: string
  /** The file name, for the header of the generated file. */
  readonly file: string
  /** The SHA-256 of the file as published (manifest.json), for the header. */
  readonly sha256: string
}

/** The Java methods and constants of BigDecimal the pseudocode may call; `big-decimal.ts` implements each of them. */
const BIG_DECIMAL_MEMBERS = new Set(['add', 'subtract', 'multiply', 'divide', 'setScale', 'compareTo', 'longValue', 'valueOf', 'ZERO', 'ONE', 'TEN', 'ROUND_UP', 'ROUND_DOWN'])
const STATEMENT_TAGS = new Set(['EVAL', 'EXECUTE', 'IF'])

function decodeEntities(text: string): string {
  return text.replace(/&(lt|gt|amp|quot|apos);/g, (_, name: string) => ({ lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" })[name] ?? '')
}

/** The document without its comments, each cut from `<!--` to its `-->`; a comment left open is refused. */
function withoutComments(xml: string): string {
  const OPEN = '<!--'
  const CLOSE = '-->'
  let out = ''
  let at = 0
  for (let start = xml.indexOf(OPEN); start !== -1; start = xml.indexOf(OPEN, at)) {
    const end = xml.indexOf(CLOSE, start + OPEN.length)
    if (end === -1) throw new SyntaxError('unterminated comment in the PAP')
    out += xml.slice(at, start)
    at = end + CLOSE.length
  }
  return out + xml.slice(at)
}

interface RawTag {
  readonly index: number
  readonly end: number
  readonly closing: boolean
  readonly name: string
  readonly inside: string
}

const TAG_NAME_CHAR = /[A-Za-z]/

/** The tags of the document, left to right, each read in one pass: outside a quoted value only `>` ends a tag. */
function* tagsOf(source: string): Generator<RawTag> {
  for (let index = source.indexOf('<'); index !== -1; index = source.indexOf('<', index + 1)) {
    let at = index + 1
    const closing = source[at] === '/'
    if (closing) at++
    const nameStart = at
    while (at < source.length && TAG_NAME_CHAR.test(source[at]!)) at++
    const name = source.slice(nameStart, at)
    if (name === '') throw new SyntaxError(`malformed tag near "${source.slice(index, index + 20)}"`)
    const insideStart = at
    while (at < source.length && source[at] !== '>') {
      if (source[at] === '"') {
        at = source.indexOf('"', at + 1)
        if (at === -1) throw new SyntaxError(`<${name}>: a quoted value is not closed`)
      }
      at++
    }
    if (at >= source.length) throw new SyntaxError(`<${name}> is not ended by >`)
    yield { index, end: at + 1, closing, name, inside: source.slice(insideStart, at) }
    index = at
  }
}

const NAME_CHAR = /[A-Za-z_]/
const SPACE = /\s/

/** The `name="value"` pairs of one tag, read left to right; anything else in the tag is refused. */
function readAttributes(tag: string, text: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  const skipSpace = (from: number) => {
    let at = from
    while (at < text.length && SPACE.test(text[at]!)) at++
    return at
  }
  let at = skipSpace(0)
  while (at < text.length) {
    if (at > 0 && !SPACE.test(text[at - 1]!)) throw new SyntaxError(`<${tag}>: attributes must be separated by space`)
    const start = at
    while (at < text.length && NAME_CHAR.test(text[at]!)) at++
    const key = text.slice(start, at)
    at = skipSpace(at)
    if (key === '' || text[at] !== '=') throw new SyntaxError(`<${tag}>: malformed attribute near "${text.slice(start, start + 20)}"`)
    at = skipSpace(at + 1)
    if (text[at] !== '"') throw new SyntaxError(`<${tag}>: the value of ${key} is not quoted`)
    const end = text.indexOf('"', at + 1)
    if (end === -1) throw new SyntaxError(`<${tag}>: the value of ${key} is not closed`)
    attrs[key] = decodeEntities(text.slice(at + 1, end))
    at = skipSpace(end + 1)
  }
  return attrs
}

/** A parser for the subset of XML the PAP uses: elements with quoted attributes, comments, no text content. */
export function parsePapXml(xml: string): XmlNode {
  const source = withoutComments(xml.replace(/^﻿/, ''))
  const root: XmlNode = { tag: '#root', attrs: {}, children: [] }
  const stack: XmlNode[] = [root]
  let last = 0
  for (const { index, end, closing, name, inside } of tagsOf(source)) {
    const between = source.slice(last, index)
    if (between.trim() !== '') throw new SyntaxError(`unexpected text in the PAP: ${between.trim().slice(0, 60)}`)
    last = end
    const body = inside.trimEnd()
    const selfClosing = body.endsWith('/')
    const attributes = selfClosing ? body.slice(0, -1) : body
    if (closing) {
      if (attributes.trim() !== '') throw new SyntaxError(`</${name}> with attributes`)
      const open = stack.pop()
      if (open?.tag !== name) throw new SyntaxError(`</${name}> closes <${open?.tag ?? 'nothing'}>`)
      continue
    }
    const attrs = readAttributes(name, attributes)
    const node: XmlNode = { tag: name, attrs, children: [] }
    stack.at(-1)!.children.push(node)
    if (!selfClosing) stack.push(node)
  }
  if (source.slice(last).trim() !== '') throw new SyntaxError('unexpected text at the end of the PAP')
  if (stack.length !== 1) throw new SyntaxError(`<${stack.at(-1)!.tag}> is not closed`)
  const pap = root.children[0]
  if (root.children.length !== 1 || pap?.tag !== 'PAP') throw new SyntaxError('the document is not one <PAP>')
  return pap
}

function only(node: XmlNode, tag: string): XmlNode {
  const found = node.children.filter((c) => c.tag === tag)
  if (found.length !== 1) throw new SyntaxError(`<${node.tag}> must have one <${tag}>, has ${found.length}`)
  return found[0]!
}

function attr(node: XmlNode, name: string): string {
  const value = node.attrs[name]
  if (value === undefined) throw new SyntaxError(`<${node.tag}> without ${name}`)
  return value
}

interface Variable {
  readonly name: string
  readonly kind: 'INPUT' | 'OUTPUT' | 'INTERNAL'
  readonly type: 'int' | 'double' | 'BigDecimal'
  readonly initial: string
}

interface Names {
  readonly fields: ReadonlySet<string>
  readonly constants: ReadonlySet<string>
  readonly arrays: ReadonlySet<string>
  readonly methods: ReadonlySet<string>
}

type Token = { readonly kind: 'name' | 'number' | 'punct' | 'space'; readonly text: string }

function tokenize(expression: string): Token[] {
  const tokens: Token[] = []
  const pattern = /(\s+)|([A-Za-z_][A-Za-z0-9_]*)|(\d+(?:\.\d+)?)|(==|!=|<=|>=|&&|\|\||[-+*/<>=!(),.[\]{};])/y
  let at = 0
  while (at < expression.length) {
    pattern.lastIndex = at
    const m = pattern.exec(expression)
    if (!m) throw new SyntaxError(`cannot read the expression at "${expression.slice(at, at + 20)}"`)
    const kind = m[1] ? 'space' : m[2] ? 'name' : m[3] ? 'number' : 'punct'
    tokens.push({ kind, text: m[0] })
    at = pattern.lastIndex
  }
  return tokens
}

/** One Java expression or assignment of the pseudocode as TypeScript. */
export function translateExpression(expression: string, names: Names): string {
  const tokens = tokenize(expression).filter((t) => t.kind !== 'space')
  let out = ''
  let i = 0
  const next = () => tokens[i + 1]?.text
  while (i < tokens.length) {
    const token = tokens[i]!
    const previous = tokens[i - 1]?.text
    if (token.kind === 'name' && previous === '.') {
      if (!BIG_DECIMAL_MEMBERS.has(token.text)) throw new SyntaxError(`BigDecimal.${token.text} is not implemented`)
      out += token.text
    } else if (token.kind === 'name' && token.text === 'new') {
      out += decimalConstructor()
      i += 5
      continue
    } else if (token.kind === 'name' && token.text === 'BigDecimal') {
      out += 'BigDecimal'
    } else if (token.kind === 'name' && names.arrays.has(token.text) && next() === '[') {
      // TAB1[J]: an index the generated code checks, so an index outside the table throws instead of reading undefined.
      const index = tokens.slice(i + 2).findIndex((t) => t.text === ']')
      if (index === -1) throw new SyntaxError(`unclosed index in "${expression}"`)
      const inner = tokens.slice(i + 2, i + 2 + index).map((t) => t.text).join(' ')
      out += `at(${token.text}, ${translateExpression(inner, names)})`
      i += 3 + index
      continue
    } else if (token.kind === 'name' && names.fields.has(token.text)) {
      out += `this.${token.text}`
    } else if (token.kind === 'name' && names.constants.has(token.text)) {
      out += token.text
    } else if (token.kind === 'name') {
      throw new SyntaxError(`"${token.text}" is not declared (in "${expression}")`)
    } else {
      out += operatorText(token.text, previous)
    }
    i += 1
  }
  return out

  function operatorText(text: string, previous: string | undefined) {
    if (text === '==' || text === '!=') {
      return ` ${text}= `
    } else if (text === '-' && (previous === undefined || ['(', ',', '=', '==', '!=', '<', '>', '<=', '>=', '&&', '||'].includes(previous))) {
      return '-'
    } else if (['=', '<', '>', '<=', '>=', '&&', '||', '+', '-', '*', '/'].includes(text)) {
      return ` ${text} `
    } else if (text === ',') {
      return ', '
    } else if (text === '{' || text === '}') {
      return text === '{' ? '[' : ']'
    } else {
      return text
    }
  }

  function decimalConstructor() {
    // `new BigDecimal(12096)`: of a whole number the same value as valueOf. Of a fraction Java would take the
    // binary value of the double, which valueOf does not; that case is refused.
    const literal = tokens[i + 3]
    if (next() !== 'BigDecimal' || tokens[i + 2]?.text !== '(' || literal?.kind !== 'number' || literal.text.includes('.') || tokens[i + 4]?.text !== ')') {
      throw new SyntaxError(`unsupported constructor in "${expression}"`)
    }
    return `BigDecimal.valueOf(${literal.text})`
  }
}

function readVariables(pap: XmlNode): Variable[] {
  const variables = only(pap, 'VARIABLES')
  const result: Variable[] = []
  for (const group of variables.children) {
    const kind = ({ INPUTS: 'INPUT', OUTPUTS: 'OUTPUT', INTERNALS: 'INTERNAL' } as const)[group.tag as 'INPUTS']
    if (!kind) throw new SyntaxError(`unknown <${group.tag}> in <VARIABLES>`)
    for (const v of group.children) {
      if (v.tag !== kind) throw new SyntaxError(`<${v.tag}> in <${group.tag}>`)
      const type = attr(v, 'type')
      if (type !== 'int' && type !== 'double' && type !== 'BigDecimal') throw new SyntaxError(`unsupported type ${type} of ${attr(v, 'name')}`)
      // Without a default (2025 lists none for most inputs) a number starts at 0 as in Java and a BigDecimal at
      // ZERO: the BMF interface treats an input not passed as 0, and the 2026 pseudocode writes that default out.
      const fallback = type === 'BigDecimal' ? 'BigDecimal.ZERO' : '0'
      result.push({ name: attr(v, 'name'), kind, type, initial: v.attrs['default'] ?? fallback })
    }
  }
  return result
}

function statements(nodes: readonly XmlNode[], names: Names, indent: string): string[] {
  const lines: string[] = []
  for (const node of nodes) {
    if (!STATEMENT_TAGS.has(node.tag)) throw new SyntaxError(`unknown statement <${node.tag}>`)
    if (node.tag === 'EVAL') lines.push(`${indent}${translateExpression(attr(node, 'exec'), names)}`)
    else if (node.tag === 'EXECUTE') {
      const method = attr(node, 'method')
      if (!names.methods.has(method)) throw new SyntaxError(`EXECUTE of an unknown method ${method}`)
      lines.push(`${indent}this.${method}()`)
    } else {
      const branches = node.children.map((c) => c.tag)
      if (branches[0] !== 'THEN' || branches.length > 2 || (branches.length === 2 && branches[1] !== 'ELSE')) {
        throw new SyntaxError(`<IF> must hold <THEN> and an optional <ELSE>, holds ${branches.join(', ')}`)
      }
      lines.push(`${indent}if (${translateExpression(attr(node, 'expr'), names)}) {`)
      lines.push(...statements(node.children[0]!.children, names, `${indent}  `))
      if (node.children[1]) {
        lines.push(`${indent}} else {`)
        lines.push(...statements(node.children[1].children, names, `${indent}  `))
      }
      lines.push(`${indent}}`)
    }
  }
  return lines
}

const TS_TYPE = { int: 'number', double: 'number', BigDecimal: 'BigDecimal' } as const

/** The TypeScript module for one pseudocode: a class named after the PAP with every variable as a field. */
export function compilePap({ xml, file, sha256 }: PapSource): string {
  const pap = parsePapXml(xml)
  const className = attr(pap, 'name')
  if (!/^Lohnsteuer\d{4}[A-Za-z]*$/.test(className)) throw new SyntaxError(`unexpected PAP name ${className}`)
  const stand = /Stand:\s*(\d{4}-\d{2}-\d{2} \d{2}:\d{2})/.exec(xml)?.[1]
  if (!stand) throw new SyntaxError('the PAP names no Stand')

  const variables = readVariables(pap)
  const constantNodes = only(pap, 'CONSTANTS').children
  const methodsNode = only(pap, 'METHODS')
  const main = only(methodsNode, 'MAIN')
  const methods = methodsNode.children.filter((m) => m.tag === 'METHOD')
  if (methods.length + 1 !== methodsNode.children.length) throw new SyntaxError('<METHODS> holds more than MAIN and METHOD')

  const names: Names = {
    fields: new Set(variables.map((v) => v.name)),
    constants: new Set(constantNodes.map((c) => attr(c, 'name'))),
    arrays: new Set(constantNodes.filter((c) => attr(c, 'type') === 'BigDecimal[]').map((c) => attr(c, 'name'))),
    methods: new Set(methods.map((m) => attr(m, 'name'))),
  }
  const empty: Names = { fields: new Set(), constants: new Set(), arrays: new Set(), methods: new Set() }

  const out: string[] = [
    `// Generated from the BMF pseudocode ${file} (Stand ${stand}, SHA-256 ${sha256})`,
    '// by packages/tarif/scripts/generate-wage-tax.mjs. Do not edit: regenerate. Names and statements are the BMF\'s.',
    "import { BigDecimal } from '../big-decimal'",
    '',
    '/** An index into a table of the PAP; outside the table it throws, as Java does. */',
    'function at(table: readonly BigDecimal[], index: number): BigDecimal {',
    '  const value = table[index]',
    "  if (value === undefined) throw new RangeError(`index ${index} outside the table`)",
    '  return value',
    '}',
    '',
  ]
  for (const c of constantNodes) {
    if (c.tag !== 'CONSTANT') throw new SyntaxError(`<${c.tag}> in <CONSTANTS>`)
    const type = attr(c, 'type')
    if (type !== 'BigDecimal' && type !== 'BigDecimal[]') throw new SyntaxError(`unsupported constant type ${type}`)
    out.push(`const ${attr(c, 'name')}: ${type === 'BigDecimal' ? 'BigDecimal' : 'readonly BigDecimal[]'} = ${translateExpression(attr(c, 'value'), empty)}`)
  }
  out.push('', `export class ${className} {`)
  for (const v of variables) out.push(`  ${v.name}: ${TS_TYPE[v.type]} = ${translateExpression(v.initial, empty)}`)
  out.push('', '  /** MAIN of the PAP: reads the inputs, sets the outputs. */', '  run(): void {')
  out.push(...statements(main.children, names, '    '))
  out.push('  }')
  for (const m of methods) {
    out.push('', `  private ${attr(m, 'name')}(): void {`)
    out.push(...statements(m.children, names, '    '))
    out.push('  }')
  }
  out.push('}', '')
  return out.join('\n')
}
