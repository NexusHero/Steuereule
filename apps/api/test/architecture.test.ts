import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/**
 * Ports & Adapters in `apps/api/src`, checked on every test run (ADR-0102).
 *
 *   1. SDK boundaries: each external SDK, and the database client, may be imported only by the files
 *      listed for it. Everything else reaches it through a port.
 *   2. Module coupling: the set of module → module imports is frozen in a baseline. A new edge is a
 *      decision that shows up in review; a removed edge must be struck from the baseline.
 *
 * Limits: imports are found by pattern, so a specifier computed at runtime is invisible.
 */

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src')
const BASELINE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'architecture-module-edges.json')

interface Boundary {
  readonly name: string
  /** npm packages: an exact name, or a scope/prefix ending in `/`. */
  readonly packages?: readonly string[]
  /** Only these named imports of the packages cross the boundary (a namespace import counts as all of them). */
  readonly names?: readonly string[]
  /** Source files (relative to `src`) that count as part of this SDK when imported. */
  readonly internal?: (file: string) => boolean
  /** Who may import it: an exact file, a directory ending in `/`, or a suffix starting with `*`. */
  readonly allowedIn: readonly string[]
  readonly instead: string
}

const BOUNDARIES: readonly Boundary[] = [
  {
    name: 'database client',
    packages: ['@prisma/', '@prisma-keystore/', 'prisma-field-encryption', '@better-auth/prisma-adapter'],
    // PrismaModule is the one file of the directory a feature module may import: it only exports providers.
    internal: (file) => file.startsWith('prisma/') && file !== 'prisma/prisma.module.ts',
    allowedIn: [
      '*.prisma.ts',
      'prisma/',
      'auth/auth.module.ts',
      'auth/better-auth.ts',
      // Builds the driver adapter every client is constructed with (Prisma 7); it holds no query.
      'common/database-adapter.ts',
      'config/assert-database-migrated.ts',
      'config/assert-database-role.ts',
      'config/assert-database-reachable.ts',
      'health/health.module.ts',
      'health/pooled-database-reachability-check.ts',
    ],
    instead: 'Depend on a repository port (*.repository.ts) or on TransactionRunner (common/transaction-runner.ts).',
  },
  {
    name: 'Prisma adapters',
    internal: (file) => file.endsWith('.prisma.ts'),
    // Modules bind a port to its adapter; better-auth runs the guest upgrade inside its own hook.
    allowedIn: ['*.module.ts', '*.prisma.ts', 'auth/better-auth.ts'],
    instead: 'Import the port next to it; only a *.module.ts names the adapter class.',
  },
  {
    name: 'object store SDKs',
    packages: ['@aws-sdk/', '@google-cloud/storage', 'google-auth-library'],
    // One file per SDK, behind the ObjectStore interface (ADR-0123).
    allowedIn: ['storage/s3-object-store.ts', 'storage/gcs-object-store.ts'],
    instead: 'Depend on ObjectStore (storage/object-store.ts) through the OBJECT_STORE token, or on STORAGE_PORT.',
  },
  {
    name: 'LangChain',
    packages: ['@langchain/'],
    allowedIn: [
      'ki/advisor-prompt.ts',
      'ki/advisor-tool-round.ts',
      'ki/advisor-tools.ts',
      'llm/agent/agent-loop.ts',
      'llm/chat-model.factory.ts',
      'ki/fake-chat-model.ts',
      'llm/langchain-single-shot.adapter.ts',
      'ki/langgraph-advisor.engine.ts',
      'ki/tools/tool-call-context.ts',
    ],
    instead: 'Use SingleShotModel (llm/single-shot-model.ts) or the advisor engine port (ADR-0038).',
  },
  { name: 'Stripe', packages: ['stripe'], allowedIn: ['unlock/stripe-payment-provider.ts'], instead: 'Use PaymentProvider (unlock/payment-provider.ts).' },
  { name: 'nodemailer', packages: ['nodemailer'], allowedIn: ['mail/smtp-email-sender.ts'], instead: 'Use EmailSender (mail/email-sender.ts).' },
  {
    name: 'better-auth',
    packages: ['better-auth', '@better-auth/'],
    allowedIn: [
      'auth/',
      'device/',
      'session/assistant-grant-lifetime.ts',
      'session/device-session-cookie.ts',
      'session/hashed-session-token-adapter.ts',
      'session/oauth-grant-models.ts',
      'session/session-absolute-cap.ts',
      'session/session-list-redaction.ts',
      'session/session-token-scope.ts',
    ],
    instead: 'Use CurrentUser. Only the listed session adapters may import the authentication SDK outside auth/ and device/.',
  },
  { name: 'MCP SDK', packages: ['@modelcontextprotocol/'], allowedIn: ['mcp/'], instead: 'The MCP server is a driving adapter; keep its SDK in mcp/.' },
  {
    name: 'Redis client',
    packages: ['ioredis'],
    allowedIn: ['run-log/run-log.redis.ts', 'run-log/advisor-run-log.redis.ts', 'advisor/advisor.module.ts', 'auth/rate-limit-storage.ts', 'redis/redis-options.ts'],
    instead: 'Use RunLog (run-log/run-log.ts), or the shared rate-limit storage (auth/rate-limit-storage.ts).',
  },
  { name: 'Playwright', packages: ['playwright-core'], allowedIn: ['account/export/pdf-renderer.playwright.ts'], instead: 'Use PdfRenderer (account/export/pdf-renderer.ts).' },
  { name: 'pdf-lib', packages: ['pdf-lib'], allowedIn: ['printout/form-renderer.ts', 'printout/summary-renderer.ts'], instead: 'Call renderForms (printout/form-renderer.ts) or renderSummary (printout/summary-renderer.ts).' },
  { name: 'OpenTelemetry', packages: ['@opentelemetry/'], allowedIn: ['telemetry/'], instead: 'Use withSpan (telemetry/tracer.ts).' },
  {
    name: 'service locator',
    packages: ['@nestjs/core'],
    names: ['ModuleRef'],
    allowedIn: [],
    instead: 'Inject a port: a token and an interface owned by the consuming module, bound by the module that provides it.',
  },
  { name: 'child processes', packages: ['node:child_process'], allowedIn: ['common/eric-sidecar.ts'], instead: 'An external process is an adapter of its own.' },
]

interface SourceImport {
  readonly from: string
  /** The npm package or `node:` module, when the specifier is not relative. */
  readonly pkg: string | null
  /** The source file under `src`, when the specifier is relative and resolves. */
  readonly file: string | null
  /** The imported bindings (`*` for a namespace or dynamic import); empty for a side-effect import. */
  readonly names?: readonly string[]
}

const STATIC_IMPORT = /^(?:import|export)\s+(?:type\s+)?(?:([\w*{}\s,$]+?)\s+from\s+)?['"]([^'"]+)['"]/gm
const DYNAMIC_IMPORT = /\b(?:import|require)\(\s*['"]([^'"]+)['"]\s*\)/g

/** `A, { B, type C as D }` → `A`, `B`, `C`; `* as ns` → `*`. */
function importedNames(clause: string | undefined): string[] {
  if (clause === undefined) return []
  return clause
    .replace(/[{}]/g, ',')
    .split(',')
    .map((part) => part.trim().replace(/^type\s+/, ''))
    .filter((part) => part.length > 0)
    .map((part) => (part.startsWith('*') ? '*' : part.split(/\s+as\s+/)[0]!))
}

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) return sourceFiles(full)
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts') ? [full] : []
  })
}

const rel = (file: string): string => path.relative(SRC, file).split(path.sep).join('/')

function resolveRelative(fromFile: string, specifier: string): string | null {
  const base = path.resolve(path.dirname(fromFile), specifier.replace(/\.js$/, ''))
  for (const candidate of [`${base}.ts`, path.join(base, 'index.ts')]) {
    if (fs.existsSync(candidate)) return rel(candidate)
  }
  return null
}

function scanImports(): SourceImport[] {
  return sourceFiles(SRC).flatMap((file) => {
    const text = fs.readFileSync(file, 'utf8')
    const found = [
      ...[...text.matchAll(STATIC_IMPORT)].map((match) => ({ specifier: match[2]!, names: importedNames(match[1]) })),
      ...[...text.matchAll(DYNAMIC_IMPORT)].map((match) => ({ specifier: match[1]!, names: ['*'] })),
    ]
    return found.map(({ specifier, names }): SourceImport => {
      const relative = specifier.startsWith('.')
      return { from: rel(file), pkg: relative ? null : specifier, file: relative ? resolveRelative(file, specifier) : null, names }
    })
  })
}

const matchesPackage = (pkg: string, pattern: string): boolean =>
  pattern.endsWith('/') ? pkg.startsWith(pattern) : pkg === pattern || pkg.startsWith(`${pattern}/`)

const isAllowed = (file: string, allowedIn: readonly string[]): boolean =>
  allowedIn.some((entry) => (entry.startsWith('*') ? file.endsWith(entry.slice(1)) : entry.endsWith('/') ? file.startsWith(entry) : file === entry))

const namesOne = (imp: SourceImport, names: readonly string[] | undefined): boolean =>
  names === undefined || (imp.names ?? ['*']).some((name) => name === '*' || names.includes(name))

function crossesBoundary(imp: SourceImport, boundary: Boundary): boolean {
  if (imp.pkg !== null) return (boundary.packages ?? []).some((pattern) => matchesPackage(imp.pkg!, pattern)) && namesOne(imp, boundary.names)
  return imp.file !== null && boundary.internal?.(imp.file) === true
}

function boundaryViolations(imports: readonly SourceImport[], boundaries: readonly Boundary[] = BOUNDARIES): string[] {
  return boundaries.flatMap((boundary) =>
    imports
      .filter((imp) => crossesBoundary(imp, boundary) && !isAllowed(imp.from, boundary.allowedIn))
      .map((imp) => `${imp.from} imports ${imp.pkg ?? imp.file} (${boundary.name}). ${boundary.instead}`),
  )
}

/** `auth/guard.ts` belongs to module `auth`; `main.ts` and `app.module.ts` are the composition root. */
const moduleOf = (file: string): string | null => (file.includes('/') ? file.split('/')[0]! : null)

function moduleEdges(imports: readonly SourceImport[]): string[] {
  const edges = new Set<string>()
  for (const imp of imports) {
    const from = moduleOf(imp.from)
    const to = imp.file === null ? null : moduleOf(imp.file)
    if (from !== null && to !== null && from !== to) edges.add(`${from} -> ${to}`)
  }
  return [...edges].sort()
}

/** The modules on a cycle of the module graph, one group per cycle (Tarjan's strongly connected components). */
function moduleCycles(edges: readonly string[]): string[][] {
  const next = new Map<string, string[]>()
  for (const edge of edges) {
    const [from, to] = edge.split(' -> ') as [string, string]
    next.set(from, [...(next.get(from) ?? []), to])
    if (!next.has(to)) next.set(to, [])
  }
  const index = new Map<string, number>()
  const low = new Map<string, number>()
  const stack: string[] = []
  const onStack = new Set<string>()
  const groups: string[][] = []
  const visit = (node: string): void => {
    index.set(node, index.size)
    low.set(node, index.get(node)!)
    stack.push(node)
    onStack.add(node)
    for (const target of next.get(node) ?? []) {
      if (!index.has(target)) {
        visit(target)
        low.set(node, Math.min(low.get(node)!, low.get(target)!))
      } else if (onStack.has(target)) low.set(node, Math.min(low.get(node)!, index.get(target)!))
    }
    if (low.get(node) !== index.get(node)) return
    const group: string[] = []
    for (let member = stack.pop(); member !== undefined; member = member === node ? undefined : stack.pop()) {
      onStack.delete(member)
      group.push(member)
    }
    if (group.length > 1) groups.push(group.sort())
  }
  for (const node of [...next.keys()].sort()) if (!index.has(node)) visit(node)
  return groups.sort((a, b) => a[0]!.localeCompare(b[0]!))
}

/**
 * One error vocabulary (ADR-0102): a failure is a DomainError (common/domain-error.ts) with a stable `code`, mapped
 * to HTTP by DomainErrorFilter. A Nest HttpException carries no code, so `new …Exception(` and `extends …Exception`
 * of @nestjs/common are allowed only in these files, each with its reason. Shrink-only: a file that stops using
 * one is struck from here, and no file may be added.
 */
const NEST_EXCEPTION_BASELINE: Readonly<Record<string, string>> = {
  // The DTO validation body: `fields` and a code, without a `message` (the web client shows the message of a
  // coded body verbatim, and the constraint texts are partly English). A DomainError always sends a message.
  'common/validation-exception-factory.ts': 'validation body without a message',
  // The OAuth device flow (RFC 8628 §3.5): its error body is `error` / `error_description`, the machine code a
  // device client reads; better-auth's own body is passed through unchanged.
  'device/device-api-error.ts': 'RFC 8628 error body of better-auth, passed through',
  'device/device.service.ts': 'RFC 8628 error body',
}

const NEST_COMMON_IMPORT = /^import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+['"]@nestjs\/common['"]/gm

/** Each `new X` or `extends X` of an exception class the file imports from @nestjs/common, as `file: new X`. */
function nestExceptionUses(file: string, text: string): string[] {
  const classes = [...text.matchAll(NEST_COMMON_IMPORT)].flatMap((match) => importedNames(match[1])).filter((name) => name.endsWith('Exception'))
  return classes.flatMap((name) => [...text.matchAll(new RegExp(`\\b(new|extends)\\s+${name}\\b`, 'g'))].map((use) => `${file}: ${use[1]} ${name}`))
}

const sourceTexts = (): { file: string; text: string }[] => sourceFiles(SRC).map((full) => ({ file: rel(full), text: fs.readFileSync(full, 'utf8') }))

describe('apps/api dependency rules', () => {
  const imports = scanImports()

  it('reads the names an import binds', () => {
    expect(importedNames('{ ModuleRef, type Reflector as R }')).toEqual(['ModuleRef', 'Reflector'])
    expect(importedNames('Default, { A }')).toEqual(['Default', 'A'])
    expect(importedNames('* as core')).toEqual(['*'])
    expect(importedNames(undefined)).toEqual([])
  })

  it('finds the source tree', () => {
    expect(imports.length).toBeGreaterThan(2000)
    expect(imports.some((imp) => imp.pkg === '@prisma/client')).toBe(true)
    expect(imports.some((imp) => imp.file === 'prisma/prisma.service.ts')).toBe(true)
  })

  it('every SDK is imported only by the files listed for it', () => {
    expect(boundaryViolations(imports)).toEqual([])
  })

  it('no boundary lists a file that does not exist or no longer imports the SDK', () => {
    const stale = BOUNDARIES.flatMap((boundary) =>
      boundary.allowedIn
        .filter((entry) => !entry.startsWith('*') && !entry.endsWith('/'))
        .filter((file) => !imports.some((imp) => imp.from === file && crossesBoundary(imp, boundary)))
        .map((file) => `${boundary.name}: ${file}`),
    )
    expect(stale).toEqual([])
  })

  // The proof that the check can fail: the same function, fed imports that break each rule.
  it.each([
    ['a service importing the Prisma client', { from: 'rental/rental.service.ts', pkg: '@prisma/client', file: null }],
    ['a service importing the encrypted client provider', { from: 'rental/rental.service.ts', pkg: null, file: 'prisma/encrypted-prisma.provider.ts' }],
    ['a service importing the Prisma transaction runner', { from: 'mcp/mcp-report.service.ts', pkg: null, file: 'prisma/transaction.ts' }],
    ['a service naming a Prisma adapter class', { from: 'receipt/receipt.service.ts', pkg: null, file: 'receipt/receipt.repository.prisma.ts' }],
    ['a port importing its adapter', { from: 'account/account-deletion.repository.ts', pkg: null, file: 'account/delete-account-transaction.prisma.ts' }],
    ['a parser importing LangChain', { from: 'receipt/parse/auto-receipt-parse.strategy.ts', pkg: '@langchain/core/messages', file: null }],
    ['a port file in llm/ importing LangChain', { from: 'llm/single-shot-model.ts', pkg: '@langchain/core/messages', file: null }],
    ['a Prisma adapter importing LangChain', { from: 'advisor/advisor.repository.prisma.ts', pkg: '@langchain/openai', file: null }],
    ['a service importing Stripe', { from: 'unlock/unlock.service.ts', pkg: 'stripe', file: null }],
    ['a session policy outside the adapters', { from: 'session/session-lifetime.ts', pkg: 'better-auth', file: null }],
    ['a feature module importing better-auth', { from: 'cockpit/cockpit.controller.ts', pkg: 'better-auth/node', file: null }],
    ['a service importing the MCP SDK', { from: 'advisor/advisor.service.ts', pkg: '@modelcontextprotocol/sdk/server/mcp.js', file: null }],
    ['a service opening a Redis connection', { from: 'advisor/advisor.service.ts', pkg: 'ioredis', file: null }],
    ['a module looking up a provider through ModuleRef', { from: 'capital/capital.module.ts', pkg: '@nestjs/core', file: null, names: ['ModuleRef'] }],
    ['a namespace import of @nestjs/core', { from: 'printout/printout.module.ts', pkg: '@nestjs/core', file: null, names: ['*'] }],
  ] satisfies [string, SourceImport][])('flags %s', (_case, forbidden) => {
    expect(boundaryViolations([forbidden])).toHaveLength(1)
  })

  it.each([
    ['a Prisma adapter importing the client', { from: 'rental/rental.repository.prisma.ts', pkg: '@prisma/client', file: null }],
    ['a module binding its adapter', { from: 'rental/rental.module.ts', pkg: null, file: 'rental/rental.repository.prisma.ts' }],
    ['a module importing PrismaModule', { from: 'rental/rental.module.ts', pkg: null, file: 'prisma/prisma.module.ts' }],
    ['a service importing the transaction port', { from: 'advisor/advisor.service.ts', pkg: null, file: 'common/transaction-runner.ts' }],
    ['a file that only sounds like a package', { from: 'unlock/unlock.service.ts', pkg: 'stripe-like-helper', file: null }],
    ['an interceptor reading metadata through Reflector', { from: 'confirmation/user-write.interceptor.ts', pkg: '@nestjs/core', file: null, names: ['Reflector'] }],
    ['the bootstrap creating the app', { from: 'main.ts', pkg: '@nestjs/core', file: null, names: ['NestFactory'] }],
  ] satisfies [string, SourceImport][])('accepts %s', (_case, allowed) => {
    expect(boundaryViolations([allowed])).toEqual([])
  })

  it('finds a cycle, and only a cycle', () => {
    expect(moduleCycles(['a -> b', 'b -> c', 'c -> a', 'c -> d', 'd -> e'])).toEqual([['a', 'b', 'c']])
    expect(moduleCycles(['a -> b', 'b -> c'])).toEqual([])
  })

  // The module graph has no cycle (ADR-0102). A port owned by the lower module, bound by the upper one in the
  // composition root (AdvisorPortsModule, TaxEstimatePortsModule), is how a module reaches one above it.
  it('no module is on a cycle of the module graph (ADR-0102)', () => {
    expect(moduleCycles(moduleEdges(imports))).toEqual([])
  })

  it.each(['mail', 'region'])('%s is independent of the consuming feature modules', (owner) => {
    expect(moduleEdges(imports).filter((edge) => edge.startsWith(owner + ' -> '))).toEqual([])
  })

  it('personal-data is a leaf: it imports no feature module', () => {
    const imported = moduleEdges(imports).filter((edge) => edge.startsWith('personal-data -> '))
    expect(imported.filter((edge) => !['personal-data -> common', 'personal-data -> prisma'].includes(edge))).toEqual([])
  })

  it('throws a DomainError, not a Nest HttpException, outside the error baseline', () => {
    const uses = sourceTexts().flatMap(({ file, text }) => nestExceptionUses(file, text))
    expect(uses.filter((use) => !Object.hasOwn(NEST_EXCEPTION_BASELINE, use.slice(0, use.indexOf(':'))))).toEqual([])
    // Shrink-only: every file in the baseline still needs its entry.
    expect(Object.keys(NEST_EXCEPTION_BASELINE).filter((file) => !uses.some((use) => use.startsWith(`${file}:`)))).toEqual([])
  })

  it.each([
    ['a thrown Nest exception', "import { BadRequestException, Injectable } from '@nestjs/common'\nthrow new BadRequestException('x')", ['p.ts: new BadRequestException']],
    ['a raw HttpException', "import {\n  HttpException,\n  HttpStatus,\n} from '@nestjs/common'\nthrow new HttpException('x', HttpStatus.PAYMENT_REQUIRED)", ['p.ts: new HttpException']],
    ['an error class built on one', "import { ForbiddenException } from '@nestjs/common'\nexport class E extends ForbiddenException {}", ['p.ts: extends ForbiddenException']],
  ])('flags %s', (_case, text, expected) => {
    expect(nestExceptionUses('p.ts', text)).toEqual(expected)
  })

  it.each([
    ['a DomainError', "import { Injectable } from '@nestjs/common'\nimport { InvalidInputError } from '../common/domain-error.js'\nthrow new InvalidInputError('C', 'x')"],
    ['an instanceof check of a caught exception', "import { HttpException } from '@nestjs/common'\nconst s = e instanceof HttpException ? e.getStatus() : 500"],
    ['a class of the same name from elsewhere', "import { FooException } from './foo.js'\nthrow new FooException()"],
  ])('accepts %s', (_case, text) => {
    expect(nestExceptionUses('p.ts', text)).toEqual([])
  })

  it('the module → module imports are exactly the baseline (UPDATE_ARCHITECTURE_BASELINE=1 rewrites it)', () => {
    const actual = moduleEdges(imports)
    if (process.env.UPDATE_ARCHITECTURE_BASELINE === '1') fs.writeFileSync(BASELINE, `${JSON.stringify(actual, null, 2)}\n`)
    const baseline = JSON.parse(fs.readFileSync(BASELINE, 'utf8')) as string[]
    expect({ added: actual.filter((edge) => !baseline.includes(edge)), removed: baseline.filter((edge) => !actual.includes(edge)) }).toEqual({ added: [], removed: [] })
  })
})
