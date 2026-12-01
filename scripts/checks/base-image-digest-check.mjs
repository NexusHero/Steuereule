// Every base image in a tracked Dockerfile is pinned by digest (image[:tag]@sha256:<64 hex>), so a rebuild of the
// same commit pulls the same bytes and a moved or hijacked tag cannot change the image. Dependabot (docker
// ecosystem, .github/dependabot.yml) moves the digest and the tag together. A FROM that names an earlier stage
// of the same file, or `scratch`, needs no digest.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const PINNED = /@sha256:[0-9a-f]{64}$/

/** The FROM lines of one Dockerfile whose image is neither digest-pinned nor an earlier stage. */
export function unpinnedBaseImages(source) {
  const stages = new Set()
  const found = []
  source.split('\n').forEach((raw, index) => {
    const match = /^\s*FROM\s+(.*)$/i.exec(raw)
    if (!match) return
    const words = match[1].trim().split(/\s+/).filter((w) => !w.startsWith('--'))
    const image = words[0]
    const alias = words.length >= 3 && words[1].toLowerCase() === 'as' ? words[2].toLowerCase() : null
    if (image && image !== 'scratch' && !stages.has(image.toLowerCase()) && !PINNED.test(image)) {
      found.push({ line: index + 1, image })
    }
    if (alias) stages.add(alias)
  })
  return found
}

function main() {
  const files = execFileSync('git', ['ls-files', '*Dockerfile', '*Dockerfile.*', '*.Dockerfile'], { encoding: 'utf8' })
    .split('\n')
    .filter(Boolean)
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
