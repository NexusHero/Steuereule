// node --test scripts/release/app-stores.test.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { appVersionFromRef, readiness, REQUIRED } from './app-stores.mjs'

const all = Object.fromEntries([...new Set(Object.values(REQUIRED).flat())].map((name) => [name, 'x']))

test('without any store credential nothing runs and every missing name is listed', () => {
  const result = readiness({})
  assert.deepEqual([result.build, result.submitIos, result.submitAndroid], [false, false, false])
  assert.deepEqual(result.missing.submitAndroid, ['EXPO_TOKEN', 'EAS_PROJECT_ID', 'EAS_OWNER', 'PLAY_SERVICE_ACCOUNT_JSON'])
})

test('the Expo token and project alone build both apps but upload nowhere', () => {
  const result = readiness({ EXPO_TOKEN: 't', EAS_PROJECT_ID: 'p', EAS_OWNER: 'o' })
  assert.deepEqual([result.build, result.submitIos, result.submitAndroid], [true, false, false])
})

test('each store uploads only with its own complete set', () => {
  const { ASC_ISSUER_ID: _omit, ...withoutIssuer } = all
  const result = readiness(withoutIssuer)
  assert.equal(result.submitIos, false)
  assert.deepEqual(result.missing.submitIos, ['ASC_ISSUER_ID'])
  assert.equal(result.submitAndroid, true)
})

test('an empty or blank value counts as missing', () => {
  assert.equal(readiness({ ...all, EXPO_TOKEN: '  ' }).build, false)
})

test('the app version is the X.Y.Z of a release tag, without a pre-release part', () => {
  assert.equal(appVersionFromRef('refs/tags/v2.0.0'), '2.0.0')
  assert.equal(appVersionFromRef('refs/tags/v2.1.3-rc.1'), '2.1.3')
  assert.equal(appVersionFromRef('refs/heads/main'), null)
  assert.equal(appVersionFromRef('refs/tags/2.0.0'), null)
  assert.equal(appVersionFromRef(undefined), null)
})

import { fillSubmitProfile } from './eas-submit-config.mjs'

const committed = { submit: { production: { ios: { ascAppId: 'PLACEHOLDER' }, android: { track: 'internal', releaseStatus: 'draft' } } } }
const paths = { ascKey: '/tmp/asc.p8', playKey: '/tmp/play.json' }

test('the submit profile takes the store ids from the environment, never the placeholders', () => {
  const env = { ASC_APP_ID: '123', APPLE_TEAM_ID: 'TEAM', ASC_KEY_ID: 'K', ASC_ISSUER_ID: 'I', PLAY_SERVICE_ACCOUNT_JSON: '{}' }
  const filled = fillSubmitProfile(committed, env, paths)
  assert.deepEqual(filled.submit.production.ios, { ascAppId: '123', appleTeamId: 'TEAM', ascApiKeyPath: '/tmp/asc.p8', ascApiKeyId: 'K', ascApiKeyIssuerId: 'I' })
  assert.deepEqual(filled.submit.production.android, { track: 'internal', releaseStatus: 'draft', serviceAccountKeyPath: '/tmp/play.json' })
  assert.equal(committed.submit.production.ios.ascAppId, 'PLACEHOLDER', 'the input is not changed')
})

test('a store without its values is removed from the profile, so no placeholder reaches eas submit', () => {
  const filled = fillSubmitProfile(committed, {}, paths)
  assert.equal(filled.submit.production.ios, undefined)
  assert.equal(filled.submit.production.android, undefined)
})

import { artifactLines } from './eas-artifacts.mjs'

test('finished builds become one download line each, named by version', () => {
  const builds = [
    { id: 'a', platform: 'IOS', status: 'FINISHED', artifacts: { buildUrl: 'https://x/a.ipa' } },
    { id: 'b', platform: 'ANDROID', status: 'FINISHED', artifacts: { buildUrl: 'https://x/b.aab' } },
  ]
  assert.deepEqual(artifactLines(builds, '2.0.0'), ['ios a https://x/a.ipa steuereule-2.0.0.ipa', 'android b https://x/b.aab steuereule-2.0.0.aab'])
})

test('a build that did not finish stops the release', () => {
  assert.throws(() => artifactLines([{ id: 'a', platform: 'IOS', status: 'ERRORED' }], '2.0.0'), /did not finish/)
})
