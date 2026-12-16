import type { OpenAPIObject } from '@nestjs/swagger'

export const revisionHeader = 'x-case-revision'

// A single edit can touch several masks and years (takeover, household, receipt assignment).
// Keep one optimistic boundary for the whole case. Chat and payment traffic are independent.
export function caseRoute(url: string, method: string) {
  const path = url.split('?')[0]!
  if (/^\/v1\/(profile|stammdaten|belege)(\/|$)/.test(path)) return path !== '/v1/belege/parse'
  if (path === '/v1/verlauf') return method === 'GET'
  if (!path.startsWith('/v1/steuerjahre/')) return false
  if (path.includes('/advisor/')) return (method === 'GET' && path.endsWith('/advisor/session')) || /\/actions\/.*(apply|undo)/.test(path)
  return !/\/(aktive-zeit|checkout|ausdruck)(\/|$)/.test(path)
}

export function documentRevisions(document: OpenAPIObject) {
  for (const [path, methods] of Object.entries(document.paths)) {
    for (const method of ['get', 'put', 'post', 'delete', 'patch'] as const) {
      const op = methods[method]
      if (!op || !caseRoute(path, method.toUpperCase())) continue
      for (const [status, response] of Object.entries(op.responses)) {
        if (response && status.startsWith('2') && !('$ref' in response)) {
          response.headers = { ...response.headers, [revisionHeader]: { schema: { type: 'string' }, description: 'Case revision for the next write' } }
        }
      }
      if (method === 'get') continue
      op.parameters ??= []
      op.parameters.push({ name: revisionHeader, in: 'header', required: false, schema: { type: 'string' },
        description: 'Send the last observed case revision. Required in production. Master data also accepts the body revision.' })
      op.responses['409'] ??= { description: 'Revision conflict. Reload before editing again.' }
      op.responses['428'] = { description: 'Update the app or reload the page to obtain a revision.' }
    }
  }
}
