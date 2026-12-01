// Every base image in a Dockerfile of the repository is pinned by digest (image[:tag]@sha256:<64 hex>), so a rebuild of the
// same commit pulls the same bytes and a moved or hijacked tag cannot change the image. Dependabot (docker
// ecosystem, .github/dependabot.yml) moves the digest and the tag together. A FROM that names an earlier stage
// of the same file, or `scratch`, needs no digest.
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const PINNED = /@sha256:[0-9a-f]{64}$/

/** The FROM lines of one Dockerfile whose image is neither digest-pinned nor an earlier stage. */
export function unpinnedBaseImages(source) {
  const stages = new Set()
  const found = []
  source.split('\n').forEach((raw, index) => {
    // Split into words first instead of matching the line with a pattern: linear in the line length (Sonar S8786).
    const all = raw.trim().split(/\s+/)
    if (all.length < 2 || all[0].toUpperCase() !== 'FROM') return
    const words = all.slice(1).filter((w) => !w.startsWith('--'))
    const image = words[0]
    const alias = words.length >= 3 && words[1].toLowerCase() === 'as' ? words[2].toLowerCase() : null
    if (image && image !== 'scratch' && !stages.has(image.toLowerCase()) && !PINNED.test(image)) {
      found.push({ line: index + 1, image })
    }
    if (alias) stages.add(alias)
  })
  return found
}

/** Folders that hold no Dockerfile of this repository: dependencies, build output, other sessions' worktrees. */
const SKIP = new Set(['node_modules', '.git', '.claude', '.turbo', '.expo', 'dist', 'coverage', 'reports', '.stryker-tmp'])
const DOCKERFILE = /(^|\.)Dockerfile(\.[\w-]+)?$/

/** Every Dockerfile under `dir`, as a path relative to it. Walks the tree itself: no git, no PATH lookup. */
export function findDockerfiles(dir, base = dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) return SKIP.has(entry.name) ? [] : findDockerfiles(full, base)
    return entry.isFile() && DOCKERFILE.test(entry.name) ? [path.relative(base, full)] : []
  })
}

function main() {
  const files = findDockerfiles(process.cwd()).sort()
  const violations = files.flatMap((file) => unpinnedBaseImages(readFileSync(file, 'utf8')).map((v) => `${file}:${v.line}: ${v.image}`))
  if (files.length === 0) {
    console.error('base-image-digest-check: no Dockerfile found — run it from the repository root')
    process.exit(1)
  }
  if (violations.length > 0) {
    console.error(`Base images not pinned by digest (image:tag@sha256:…):\n  ${violations.join('\n  ')}`)
    process.exit(1)
  }
  console.log(`base-image-digest-check: ${files.length} Dockerfiles, every base image pinned by digest`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main()
