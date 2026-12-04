// Reads the JSON of `eas build --json` and prints one line per build: platform, build id, download URL, file name.
// Fails when a build did not finish, so the release never attaches a missing app.
// Usage: node scripts/release/eas-artifacts.mjs <builds.json> <version>
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

/** @pure-helper — the download list of finished EAS builds; throws on a build that did not finish. */
export function artifactLines(builds, version) {
  return builds.map((build) => {
    if (build.status !== 'FINISHED' || !build.artifacts?.buildUrl) {
      throw new Error(`EAS build ${build.id} (${build.platform}) did not finish: ${build.status}`)
    }
    const ext = build.platform === 'IOS' ? 'ipa' : 'aab'
    return `${build.platform.toLowerCase()} ${build.id} ${build.artifacts.buildUrl} steuereule-${version}.${ext}`
  })
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [file, version] = process.argv.slice(2)
  try {
    console.log(artifactLines(JSON.parse(readFileSync(file, 'utf8')), version).join('\n'))
  } catch (error) {
    console.log(`::error::${error.message}`)
    process.exit(1)
  }
}
