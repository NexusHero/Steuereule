import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// docs/subsystems.html names controllers, services, repository tokens, core functions, routes and files.
// Like data-model-doc.test.ts, this test compares the page with the code so a rename or removal fails CI.

const root = fileURLToPath(new URL('../../..', import.meta.url))
const read = (relPath: string): string => readFileSync(join(root, relPath), 'utf8')

function walkTs(dir: string): string[] {
  const full = join(root, dir)
  const out: string[] = []
  for (const entry of readdirSync(full, { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`
    if (entry.isDirectory()) out.push(...walkTs(rel))
    else if (entry.name.endsWith('.ts')) out.push(rel)
  }
  return out
}

const PROSE_WORDS = new Set([
  'GET',
  'PUT',
  'POST',
  'DELETE',
  'Map',
  'setImmediate',
  'value',
  'children',
  'rental',
  'advisor',
  'Advisor',
  'rollsBack',
])

export function extractCodeSpans(html: string): string[] {
  return [...new Set([...html.matchAll(/<code>([^<]+)<\/code>/g)].map((m) => m[1] ?? '').filter(Boolean))]
}

export function missingIdentifiers(spans: string[], combinedSource: string): string[] {
  const identRe = /^[A-Za-z_][A-Za-z0-9_]*$/
  return spans.filter((span) => identRe.test(span) && !PROSE_WORDS.has(span) && !new RegExp(`\\b${span}\\b`).test(combinedSource))
}

export function missingRoutes(
  spans: string[],
  openapiPaths: Record<string, Record<string, unknown>>,
  excludedRoutes: Set<string>,
): string[] {
  const missing: string[] = []
  for (const span of spans) {
    const match = /^(GET|POST|PUT|DELETE) (\/.*|…\/.*)$/.exec(span)
    if (!match?.[1] || !match[2]) continue
    const method = match[1].toLowerCase()
    const path = match[2].replace(/^…/, '/v1/steuerjahre/{jahr}').replaceAll(/:([A-Za-z0-9_]+)/g, '{$1}')
    if (excludedRoutes.has(`${match[1]} ${path}`)) continue
    if (!openapiPaths[path]?.[method]) missing.push(`${match[1]} ${path}`)
  }
  return missing
}

describe('docs/subsystems.html against apps/api and packages/core', () => {
  const page = read('docs/subsystems.html')
  const spans = extractCodeSpans(page)
  const sourceFiles = [...walkTs('apps/api/src'), ...walkTs('packages/core/src')]
  const combinedSource = `${sourceFiles.map(read).join('\n')}\n${read('apps/api/prisma/schema.prisma')}`
  const openapi = JSON.parse(read('apps/api/openapi.json')) as { paths: Record<string, Record<string, unknown>> }

  // Routes marked @ApiExcludeEndpoint() in their controller are not in openapi.json; checked in controller source.
  const excludedFromOpenApi = new Set([
    'POST /v1/zahlung/stripe/webhook',
    'GET /v1/steuerjahre/{jahr}/ausdruck/vorlage/{formular}',
    'POST /mcp',
    'GET /mcp',
    'DELETE /mcp',
  ])

  it('every class, function, port token and model named in <code> exists in the codebase', () => {
    expect(missingIdentifiers(spans, combinedSource)).toEqual([])
  })

  it('every concrete .ts file path named in <code> exists on disk', () => {
    const fileSpans = spans.filter((s) => s.endsWith('.ts') && !s.includes('*'))
    const missing = fileSpans.filter((rel) => {
      const candidates = [rel, `apps/api/src/${rel}`, `apps/api/src/account/${rel}`]
      return !candidates.some((c) => existsSync(join(root, c)))
    })
    expect(missing).toEqual([])
  })

  it('every route named in <code> exists in openapi.json or as an @ApiExcludeEndpoint route', () => {
    expect(missingRoutes(spans, openapi.paths, excludedFromOpenApi)).toEqual([])
    expect(read('apps/api/src/unlock/unlock.controller.ts')).toContain("v1/zahlung/stripe/webhook")
    expect(read('apps/api/src/printout/printout.controller.ts')).toContain(":jahr/ausdruck/vorlage/:formular")
    expect(read('apps/api/src/mcp/mcp.controller.ts')).toContain("@Controller('mcp')")
  })

  // ADR-0021 control proof: a renamed identifier or a removed route is caught.
  it('notices a renamed symbol and a removed route', () => {
    const fakeSpans = extractCodeSpans('<code>CockpitService</code> <code>RemovedGhostService</code> <code>GET …/removed</code>')
    expect(missingIdentifiers(fakeSpans, 'class CockpitService {}')).toEqual(['RemovedGhostService'])
    expect(missingRoutes(fakeSpans, {}, new Set())).toEqual(['GET /v1/steuerjahre/{jahr}/removed'])
  })
})
