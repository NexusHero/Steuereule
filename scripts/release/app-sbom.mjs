// CycloneDX SBOM of the native app (ADR-0122 rule 12; CRA Annex I Part II (1), BSI TR-03183-2): every package of the
// production dependency tree of @steuereule/mobile-web, as pnpm installed it from the lockfile, with its licence and
// the dependency graph. Called by .github/workflows/release.yml:
//   pnpm --filter @steuereule/mobile-web list --prod --depth Infinity --json > deps.json
//   node scripts/release/app-sbom.mjs deps.json <version> > sbom-release-app.cdx.json
// `trivy fs apps/mobile-web` finds no lockfile in the app's directory and lists nothing, which is why this exists.
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

/** Package URL of an npm package (purl spec: the scope's @ is percent-encoded). */
export function npmPurl(name, version) {
  return `pkg:npm/${name.replace(/^@/, '%40')}@${version}`
}

/** Licence of a package.json: the SPDX `license` field, or the names of the older `licenses` array. */
function licensesOf(manifest) {
  const names = typeof manifest.license === 'string' ? [manifest.license]
    : typeof manifest.license?.type === 'string' ? [manifest.license.type]
    : Array.isArray(manifest.licenses) ? manifest.licenses.map((entry) => (typeof entry === 'string' ? entry : entry?.type)).filter(Boolean)
    : []
  return names.map((name) => ({ license: { name } }))
}

/**
 * The package.json of an installed package, by the path pnpm reports; null for an optional package of another platform,
 * which the lockfile lists but this machine did not install.
 */
export function readManifest(path) {
  try {
    return JSON.parse(readFileSync(join(path, 'package.json'), 'utf8'))
  } catch (error) {
    if (error?.code === 'ENOENT') return null
    throw error
  }
}

/**
 * @param {Array<{ name: string, version: string, dependencies?: object }>} list output of `pnpm list --json` for one project
 * @param {{ version: string, timestamp: string, serialNumber: string, manifest: (path: string) => object | null }} options
 */
export function appSbom(list, { version, timestamp, serialNumber, manifest }) {
  if (!Array.isArray(list) || list.length !== 1) throw new Error('expected the pnpm list of exactly one project')
  const [project] = list
  const components = new Map()
  const graph = new Map()

  // pnpm prints the dependencies of a package once and leaves them out where it repeats, so every occurrence is merged.
  const visit = (dependencies) => {
    const refs = []
    for (const [name, node] of Object.entries(dependencies ?? {})) {
      const data = manifest(node.path)
      // A workspace package is a link: its version is the one in its package.json.
      const linked = String(node.version).startsWith('link:')
      if (linked && typeof data?.version !== 'string') throw new Error(`workspace package ${name} has no package.json with a version at ${node.path}`)
      const resolvedVersion = linked ? data.version : node.version
      const ref = npmPurl(name, resolvedVersion)
      refs.push(ref)
      if (!components.has(ref)) {
        const slash = name.startsWith('@') ? name.indexOf('/') : -1
        components.set(ref, {
          type: 'library',
          'bom-ref': ref,
          ...(slash > 0 ? { group: name.slice(0, slash), name: name.slice(slash + 1) } : { name }),
          version: resolvedVersion,
          purl: ref,
          licenses: data ? licensesOf(data) : [],
        })
        graph.set(ref, new Set())
      }
      for (const child of visit(node.dependencies)) graph.get(ref).add(child)
    }
    return refs
  }
  const direct = visit(project.dependencies)
  if (components.size === 0) throw new Error(`${project.name} has no production dependencies in the list: refusing an empty SBOM`)

  const root = npmPurl(project.name, version)
  return {
    bomFormat: 'CycloneDX',
    specVersion: '1.6',
    serialNumber,
    version: 1,
    metadata: {
      timestamp,
      tools: { components: [{ type: 'application', name: 'scripts/release/app-sbom.mjs' }] },
      component: { type: 'application', 'bom-ref': root, name: project.name, version, purl: root },
    },
    components: [...components.values()].sort((a, b) => a['bom-ref'].localeCompare(b['bom-ref'])),
    dependencies: [
      { ref: root, dependsOn: [...new Set(direct)].sort((a, b) => a.localeCompare(b)) },
      ...[...graph.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([ref, children]) => ({ ref, dependsOn: [...children].sort((a, b) => a.localeCompare(b)) })),
    ],
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [listPath, version] = process.argv.slice(2)
  if (!listPath || !version) {
    console.error('usage: node scripts/release/app-sbom.mjs <pnpm-list.json> <version>')
    process.exit(2)
  }
  const sbom = appSbom(JSON.parse(readFileSync(listPath, 'utf8')), {
    version,
    timestamp: new Date().toISOString(),
    serialNumber: `urn:uuid:${randomUUID()}`,
    manifest: readManifest,
  })
  process.stdout.write(`${JSON.stringify(sbom, null, 2)}\n`)
}
