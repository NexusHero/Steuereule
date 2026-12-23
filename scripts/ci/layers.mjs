import { parse } from '@babel/parser'
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { posix, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const repo = fileURLToPath(new URL('../../', import.meta.url))
const screens = 'apps/mobile-web/src/screens/'
const mobile = 'apps/mobile-web/src/'
const mobileRules = [
  { from: ['screens'], to: ['navigation'] },
  { from: ['routing'], to: ['screens', 'navigation'] },
  { from: ['lib'], to: ['auth'] },
  { from: ['net'], to: ['auth', 'lib'] },
  { from: ['chat', 'forms', 'household', 'documents'], to: ['screens', 'navigation'] },
]

function describeRule({ from, to }) {
  return from.join(', ') + ' -> ' + to.map(part => '!' + part).join(', ')
}

const rules = [
  'packages/core -> only packages/tarif',
  'apps/* -> !other apps',
  'packages/core -> !apps/api, !apps/mobile-web',
  'packages/ui -> !apps',
  'screens -> own, shared, public',
  ...mobileRules.map(describeRule),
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
  const declared = new Set(actual)
  if (actual.length !== expected.length || expected.some(entry => !declared.has(entry))) {
    throw Error('architecture.md package list differs from workspace manifests')
  }
  for (const rule of rules) if (!markdown.split('\n').includes(rule)) throw Error('architecture.md missing rule ' + rule)
}

// Parse imports rather than matching examples in comments or strings.
function specifiers(code, filename, exported) {
  const found = []
  const ast = parse(code, { sourceType: 'unambiguous', plugins: ['typescript', 'decorators-legacy', ...(filename.endsWith('x') ? ['jsx'] : [])] })
  function visit(node) {
    if (!node || typeof node !== 'object') return
    if (node.source?.type === 'StringLiteral') found.push({
      specifier: node.source.value,
      typeOnly: node.importKind === 'type' || node.exportKind === 'type' ||
        (node.specifiers?.length > 0 && node.specifiers.every(s => s.importKind === 'type' || s.exportKind === 'type')),
      names: node.specifiers?.map(s => s.imported?.name ?? s.local?.name),
    })
    if (node.type === 'CallExpression' && (node.callee.type === 'Import' || node.callee.name === 'require')) {
      const arg = node.arguments[0]
      if (arg?.type === 'StringLiteral') found.push({ specifier: arg.value })
    }
    if (node.type === 'TSImportType' || node.type === 'TSExternalModuleReference') found.push({ specifier: (node.argument ?? node.expression).value, typeOnly: node.type === 'TSImportType' })
    for (const key of Object.keys(node)) if (key !== 'loc') visit(node[key])
  }
  if (exported) {
    for (const statement of ast.program.body) {
      if (statement.type !== 'ExportNamedDeclaration') continue
      const decl = statement.declaration
      if (decl?.id) exported.add(decl.id.name)
      for (const item of decl?.declarations ?? []) exported.add(item.id.name)
      for (const item of statement.specifiers) exported.add(item.exported.name)
    }
  }
  visit(ast.program)
  return found
}

function entryPoints(markdown) {
  const rows = [...markdown.matchAll(/^- (\S+) → (.+)$/gm)]
  const map = new Map(rows.map(([,path,names]) => [path, names.split(', ')]))
  if (map.size !== rows.length) throw Error('Duplicate screen entry in architecture.md')
  return map
}

const entries = entryPoints(readFileSync(repo + 'architecture.md', 'utf8'))

const screenBaseline = JSON.parse(readFileSync(new URL('./screen-baseline.json', import.meta.url), 'utf8'))

export function checkEntries(allowed, used, exported, baseline = screenBaseline) {
  const problems = []
  if (!Number.isSafeInteger(baseline.paths) || !Number.isSafeInteger(baseline.names)) throw Error("Invalid screen baseline")
  const namesCount = [...allowed.values()].flat().length
  if (allowed.size > baseline.paths || namesCount > baseline.names) problems.push('Use public/ for new screen entry points')
  if (allowed.size < baseline.paths || namesCount < baseline.names) {
    problems.push('Lower screen-baseline.json to match remaining entries (' + allowed.size + ' paths, ' + namesCount + ' names)')
  }
  for (const [path, names] of allowed) {
    for (const name of names) {
      if (!exported.get(path)?.has(name)) problems.push(path + ' → ' + name + ' (missing export)')
      if (!used.get(path)?.has(name)) problems.push(path + ' → ' + name + ' (unused entry)')
    }
  }
  return problems
}

function mobileBoundary(file, target) {
  const source = file.slice(mobile.length).split('/')[0]
  const destination = target.slice(mobile.length).split('/')[0]
  const rule = mobileRules.find(({ from, to }) => from.includes(source) && to.includes(destination))
  if (rule) return describeRule(rule)
}

function boundary(file, target) {
  if (file.startsWith(mobile) && target.startsWith(mobile)) return mobileBoundary(file, target)
  if (file.startsWith('packages/core/') && /^(apps|packages|e2e)(\/|$)/.test(target) && !/^packages\/(core|tarif)(\/|$)/.test(target)) return rules[0]
  if (file.startsWith('apps/') && target.startsWith('apps/') && file.split('/')[1] !== target.split('/')[1]) return rules[1]
  if (file.startsWith('packages/ui/') && target.startsWith('apps/')) return 'ui cannot import apps'
}

export function checkImports(file, code, inventory, state) {
  const exported = new Set()
  const items = specifiers(code, file, exported)
  const imports = new Set()
  state?.imports?.set(file, imports)
  if (file.startsWith(screens)) state?.exports.set(file.slice(screens.length).replace(/\.tsx?$/, ''), exported)
  for (const { specifier, names, typeOnly } of items) {
    const pkg = inventory.find(({name}) => specifier === name || specifier.startsWith(name + '/'))
    const target = specifier.startsWith('.') ? posix.join(posix.dirname(file), specifier)
      : pkg ? posix.join(pkg.path, specifier.slice(pkg.name.length)) : specifier
    if (specifier.startsWith('.')) imports.add({ target, typeOnly })
    const violation = rule => {
      if (!state) throw Error(file + ' cannot reach ' + specifier + ' (' + rule + ')')
      state.errors.push(file + ' → ' + specifier + ' (' + rule + ')')
    }
    const rule = boundary(file, target)
    if (rule) violation(rule)
    if (!file.startsWith(screens) || !target.startsWith(screens)) continue
    const path = target.slice(screens.length)
    const [area, sub] = path.split('/')
    const section = file.slice(screens.length).split('/')[0]
    const owner = section.endsWith('Screen.tsx') ? section.slice(0, -10).toLowerCase() : section
    if (area === owner || area === 'shared' || sub === 'public') continue
    const allowed = (state?.entries ?? entries).get(path)
    if (!names?.length || !names.every(name => allowed?.includes(name))) violation('screens → own, shared, public')
    else if (state) {
      if (!state.used.has(path)) state.used.set(path, new Set())
      for (const name of names) state.used.get(path).add(name)
    }
  }
}

export function checkLayers(root = repo) {
  const inventory = packages(root)
  const doc = readFileSync(root + 'architecture.md', 'utf8')
  checkInventory(doc, inventory)
  const state = { imports: new Map(), entries: entryPoints(doc), exports: new Map(), used: new Map(), errors: [] }
  for (const dir of ['packages/core/src', 'packages/ui/src', 'apps/api/src', 'apps/mobile-web/src', 'apps/website/src']) {
    for (const name of readdirSync(root + dir, { recursive: true })) {
      if (!/\.[cm]?[jt]sx?$/.test(name) || /\.(test|spec)\./.test(name)) continue
      const path = posix.join(dir, name)
      checkImports(relative(root, root + path), readFileSync(root + path, 'utf8'), inventory, state)
    }
  }
  return [...state.errors, ...importCycles(state.imports), ...checkEntries(state.entries, state.used, state.exports)]
}

// Resolve each platform separately so that two mutually exclusive device adapters cannot form a cycle.
function resolveSource(imports, target, suffixes) {
  if (imports.has(target)) return target
  const path = target.replace(/\.jsx?$/, '')
  for (const base of [path, path + '/index']) {
    for (const suffix of suffixes) {
      for (const extension of ['.ts', '.tsx', '.js', '.jsx']) {
        const name = base + suffix + extension
        if (imports.has(name)) return name
      }
    }
  }
}

export function importCycles(imports) {
  const cycles = new Set()
  const files = [...imports.keys()].sort((left, right) => left.localeCompare(right, 'en'))
  for (const suffixes of [[''], ['.web', ''], ['.ios', '.native', ''], ['.android', '.native', '']]) {
    const done = new Set()
    const active = new Set()
    function visit(file) {
      if (done.has(file)) return
      if (active.has(file)) {
        const stack = [...active]
        cycles.add([...stack.slice(stack.indexOf(file)), file].join(' → '))
        return
      }
      active.add(file)
      for (const { target, typeOnly } of imports.get(file)) {
        // TypeScript reads the shared contract even when Metro selects a device adapter at runtime.
        const dependency = resolveSource(imports, target, typeOnly ? [''] : suffixes)
        if (dependency) visit(dependency)
      }
      active.delete(file)
      done.add(file)
    }
    for (const file of files) visit(file)
  }
  return [...cycles]
}
