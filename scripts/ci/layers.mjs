import { parse } from '@babel/parser'
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { posix, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const repo = fileURLToPath(new URL('../../', import.meta.url))
const screens = 'apps/mobile-web/src/screens/'
const rules = [
  'packages/core -> !apps/api, !apps/mobile-web',
  'packages/ui -> !apps',
  'screens -> own, shared, public',
]

export function packages(root) {
  const folders = ['e2e', ...['apps', 'packages'].flatMap(parent =>
    readdirSync(root + parent).map(name => parent + '/' + name))]
  return folders.filter(path => existsSync(root + path + '/package.json')).map(path => {
    const { name } = JSON.parse(readFileSync(root + path + '/package.json', 'utf8'))
    return { path, name }
  })
}

export function checkInventory(markdown, inventory) {
  const actual = [...markdown.matchAll(/^\| `([^\x60]+)` \| `([^\x60]+)` \|/gm)].map(([,path,name]) => path + ' ' + name)
  const expected = inventory.map(({ path, name }) => path + ' ' + name)
  if (actual.sort().join('\n') !== expected.sort().join('\n')) throw Error('architecture.md package list differs from workspace manifests')
  for (const rule of rules) if (!markdown.split('\n').includes(rule)) throw Error('architecture.md missing rule ' + rule)
}

// Parse imports rather than matching examples in comments or strings.
function specifiers(code, filename) {
  const found = []
  const ast = parse(code, { sourceType: 'unambiguous', plugins: ['typescript', 'decorators-legacy', ...(filename.endsWith('x') ? ['jsx'] : [])] })
  function visit(node) {
    if (!node || typeof node !== 'object') return
    if (node.source?.type === 'StringLiteral') found.push({
      specifier: node.source.value,
      names: node.specifiers?.map(s => s.imported?.name ?? s.local?.name),
    })
    if (node.type === 'CallExpression' && (node.callee.type === 'Import' || node.callee.name === 'require')) {
      const arg = node.arguments[0]
      if (arg?.type === 'StringLiteral') found.push({ specifier: arg.value })
    }
    if (node.type === 'TSImportType' || node.type === 'TSExternalModuleReference') found.push({ specifier: (node.argument ?? node.expression).value })
    for (const key of Object.keys(node)) if (key !== 'loc') visit(node[key])
  }
  visit(ast.program)
  return found
}

const entries = new Map([...readFileSync(repo + 'architecture.md', 'utf8').matchAll(/^- (\S+) → (.+)$/gm)]
  .map(([,path,names]) => [path, names.split(', ')]))

export function checkImports(file, code, inventory) {
  for (const { specifier, names } of specifiers(code, file)) {
    const pkg = inventory.find(({name}) => specifier === name || specifier.startsWith(name + '/'))
    const target = specifier.startsWith('.') ? posix.join(posix.dirname(file), specifier)
      : pkg ? posix.join(pkg.path, specifier.slice(pkg.name.length)) : specifier
    const violation = () => { throw Error(file + ' cannot reach ' + specifier) }
    if (file.startsWith('packages/core/') && /^apps\/(api|mobile-web)(\/|$)/.test(target)) violation()
    if (file.startsWith('packages/ui/') && target.startsWith('apps/')) violation()
    if (!file.startsWith(screens) || !target.startsWith(screens)) continue
    const [area, sub] = target.slice(screens.length).split('/')
    const section = file.slice(screens.length).split('/')[0]
    const owner = section.endsWith('Screen.tsx') ? section.slice(0, -10).toLowerCase() : section
    if (area === owner || area === 'shared' || sub === 'public') continue
    const allowed = entries.get(target.slice(screens.length))
    if (!names?.length || !names.every(name => allowed?.includes(name))) violation()
  }
}

export function checkLayers(root = repo) {
  const inventory = packages(root)
  checkInventory(readFileSync(root + 'architecture.md', 'utf8'), inventory)
  for (const dir of ['packages/core/src', 'packages/ui/src', screens]) {
    for (const name of readdirSync(root + dir, { recursive: true })) {
      if (!/\.[cm]?[jt]sx?$/.test(name) || /\.(test|spec)\./.test(name)) continue
      const path = posix.join(dir, name)
      checkImports(relative(root, root + path), readFileSync(root + path, 'utf8'), inventory)
    }
  }
}
