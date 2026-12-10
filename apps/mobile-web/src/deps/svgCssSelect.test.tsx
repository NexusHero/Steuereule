// react-native-svg asks for css-select 5, whose selector parser (css-what < 8.1.0) has three open advisories
// (GHSA-4x64-245j-54h4, GHSA-2xp8-p559-r942, GHSA-9j36-46c5-8qff). The workspace overrides it to the major that
// uses the patched parser. This pins both halves: the patched parser is what resolves, and the newer css-select
// still answers the call react-native-svg makes (default export, its own tree adapter).
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'

interface Node {
  readonly tag: string
  readonly props: Readonly<Record<string, string>>
  readonly children: readonly Node[]
  parent: Node | null
}

function node(tag: string, props: Record<string, string> = {}, children: Node[] = []): Node {
  const self: Node = { tag, props, children, parent: null }
  for (const child of children) child.parent = self
  return self
}

// The adapter's shape as react-native-svg's css.tsx hands it over.
const adapter = {
  isTag: (n: Node): n is Node => typeof n === 'object',
  getParent: (n: Node) => n.parent,
  getChildren: (n: Node) => [...n.children],
  getName: (n: Node) => n.tag,
  getText: () => '',
  getAttributeValue: (n: Node, name: string) => n.props[name] ?? '',
  hasAttrib: (n: Node, name: string) => name in n.props,
  getSiblings: (n: Node) => (n.parent ? [...n.parent.children] : [n]),
  removeSubsets: (nodes: Node[]) => nodes,
  existsOne: (test: (n: Node) => boolean, nodes: Node[]): boolean => nodes.some((n) => test(n) || adapter.existsOne(test, [...n.children])),
  findOne: (test: (n: Node) => boolean, nodes: Node[]): Node | null => {
    for (const n of nodes) {
      if (test(n)) return n
      const inner = adapter.findOne(test, [...n.children])
      if (inner) return inner
    }
    return null
  },
  findAll: (test: (n: Node) => boolean, nodes: Node[]): Node[] => nodes.flatMap((n) => [...(test(n) ? [n] : []), ...adapter.findAll(test, [...n.children])]),
}

const fromSvg = createRequire(createRequire(import.meta.url).resolve('react-native-svg/package.json'))
const load = (request: string) => import(/* @vite-ignore */ pathToFileURL(fromSvg.resolve(request)).href)

describe('the css-select react-native-svg resolves', () => {
  it('parses selectors with a css-what that has the three advisories fixed (>= 8.1.0)', () => {
    const fromSelect = createRequire(fromSvg.resolve('css-select'))
    const { version } = fromSelect('css-what/package.json') as { version: string }
    const [major = 0, minor = 0] = version.split('.').map(Number)
    expect(major > 8 || (major === 8 && minor >= 1), `css-what ${version}`).toBe(true)
  })

  it('still answers the call react-native-svg makes: default export, selector, tree, adapter', async () => {
    const cssSelect = ((await load('css-select')) as { default: (selector: string, root: Node, options: object) => Node[] }).default
    const hit = node('rect', { class: 'mark', fill: 'red' })
    const tree = node('svg', {}, [node('style'), node('g', {}, [hit, node('rect', { fill: 'blue' })])])
    const options = { xmlMode: true, adapter }
    expect(cssSelect('style', tree, options).map((n) => n.tag)).toEqual(['style'])
    expect(cssSelect('g > rect.mark', tree, options)).toEqual([hit])
    expect(cssSelect('rect[fill="blue"]', tree, options)).toHaveLength(1)
  })

  it('parses and writes back a selector nested 20.000 deep without exhausting the call stack', async () => {
    const fromSelect = createRequire(fromSvg.resolve('css-select'))
    const cssWhat = (await import(/* @vite-ignore */ pathToFileURL(fromSelect.resolve('css-what')).href)) as { parse: (selector: string) => unknown[][]; stringify: (ast: unknown[][]) => string }
    const deep = `${':not('.repeat(20_000)}rect${')'.repeat(20_000)}`
    expect(cssWhat.stringify(cssWhat.parse(deep))).toBe(deep)
  })
})
