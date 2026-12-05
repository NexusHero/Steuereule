// App-store release (ADR-0122 rule 12): which steps of the native release can run with the credentials this
// repository has. Called by .github/workflows/release.yml; prints GitHub step outputs and one notice per missing
// credential. A missing credential never fails the release: the server deploy is independent of the stores, and the
// owner sets the store accounts up with scripts/setup/app-stores-wizard.sh.
import { appendFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

/** Credentials per step; the names are GitHub secrets (S) or repository variables (V) of the environment app-stores. */
export const REQUIRED = Object.freeze({
  build: ['EXPO_TOKEN', 'EAS_PROJECT_ID', 'EAS_OWNER'],
  submitIos: ['EXPO_TOKEN', 'EAS_PROJECT_ID', 'EAS_OWNER', 'ASC_APP_ID', 'APPLE_TEAM_ID', 'ASC_API_KEY_P8', 'ASC_KEY_ID', 'ASC_ISSUER_ID'],
  submitAndroid: ['EXPO_TOKEN', 'EAS_PROJECT_ID', 'EAS_OWNER', 'PLAY_SERVICE_ACCOUNT_JSON'],
})

const present = (env, name) => typeof env[name] === 'string' && env[name].trim() !== ''

/** @returns {{ build: boolean, submitIos: boolean, submitAndroid: boolean, missing: Record<string, string[]> }} */
export function readiness(env) {
  const missing = {}
  const ok = {}
  for (const [step, names] of Object.entries(REQUIRED)) {
    missing[step] = names.filter((name) => !present(env, name))
    ok[step] = missing[step].length === 0
  }
  return { build: ok.build, submitIos: ok.submitIos, submitAndroid: ok.submitAndroid, missing }
}

/** The marketing version of a release ref refs/tags/vX.Y.Z[-pre]: the stores take X.Y.Z only. */
export function appVersionFromRef(ref) {
  const match = /^refs\/tags\/v(\d+\.\d+\.\d+)(?:-[0-9A-Za-z.-]+)?$/.exec(ref ?? '')
  return match ? match[1] : null
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const result = readiness(process.env)
  const version = appVersionFromRef(process.env.GITHUB_REF)
  const labels = { build: 'App builds', submitIos: 'Upload to TestFlight', submitAndroid: 'Upload to Google Play (internal)' }
  for (const [step, names] of Object.entries(result.missing)) {
    if (names.length > 0) {
      console.log(`::notice title=${labels[step]} skipped::missing ${names.join(', ')} (set them up with scripts/setup/app-stores-wizard.sh)`)
    }
  }
  const lines = [
    `build=${result.build && version !== null}`,
    `submit_ios=${result.build && result.submitIos && version !== null}`,
    `submit_android=${result.build && result.submitAndroid && version !== null}`,
    `version=${version ?? ''}`,
  ]
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, lines.join('\n') + '\n')
  else console.log(lines.join('\n'))
}
