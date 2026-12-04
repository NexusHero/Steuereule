// Fills the submit profile of apps/mobile-web/eas.json from the environment app-stores at release time
// (ADR-0122 rule 12). The committed file carries placeholders only, so no store id lives in the repository.
// Usage: node scripts/release/eas-submit-config.mjs <eas.json> <asc-key-path> <play-key-path>
import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

/** @pure-helper — the eas.json with the production submit profile filled in; a store without its values is left out. */
export function fillSubmitProfile(easJson, env, paths) {
  const config = structuredClone(easJson)
  const production = { ...(config.submit?.production ?? {}) }
  if (env.ASC_APP_ID && env.APPLE_TEAM_ID && env.ASC_KEY_ID && env.ASC_ISSUER_ID) {
    production.ios = {
      ascAppId: env.ASC_APP_ID,
      appleTeamId: env.APPLE_TEAM_ID,
      ascApiKeyPath: paths.ascKey,
      ascApiKeyId: env.ASC_KEY_ID,
      ascApiKeyIssuerId: env.ASC_ISSUER_ID,
    }
  } else {
    delete production.ios
  }
  if (env.PLAY_SERVICE_ACCOUNT_JSON) {
    production.android = { ...(production.android ?? {}), serviceAccountKeyPath: paths.playKey, track: 'internal', releaseStatus: 'draft' }
  } else {
    delete production.android
  }
  config.submit = { ...(config.submit ?? {}), production }
  return config
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [file, ascKey, playKey] = process.argv.slice(2)
  const filled = fillSubmitProfile(JSON.parse(readFileSync(file, 'utf8')), process.env, { ascKey, playKey })
  writeFileSync(file, JSON.stringify(filled, null, 2) + '\n')
}
