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

import { appSbom, npmPurl } from './app-sbom.mjs'

const sbomOptions = (manifests) => ({ version: '2.0.0', timestamp: '2026-12-05T00:00:00.000Z', serialNumber: 'urn:uuid:x', manifest: (path) => manifests[path] ?? null })

test('the app SBOM lists every package of the tree once, also where pnpm leaves a repeated subtree out', () => {
  const list = [{
    name: '@steuereule/mobile-web',
    dependencies: {
      expo: { version: '58.1.0', path: '/expo', dependencies: { 'expo-modules-core': { version: '3.0.0', path: '/emc', dependencies: { invariant: { version: '2.2.4', path: '/inv' } } } } },
      'expo-camera': { version: '58.0.0', path: '/cam', dependencies: { 'expo-modules-core': { version: '3.0.0', path: '/emc' } } },
      '@steuereule/core': { version: 'link:../../packages/core', path: '/core' },
    },
  }]
  const manifests = { '/expo': { license: 'MIT' }, '/emc': { license: 'MIT' }, '/inv': { license: 'MIT' }, '/cam': { licenses: [{ type: 'MIT' }] }, '/core': { version: '0.0.0' } }
  const sbom = appSbom(list, sbomOptions(manifests))
  assert.equal(sbom.bomFormat, 'CycloneDX')
  assert.deepEqual(sbom.components.map((c) => c.purl), ['pkg:npm/%40steuereule/core@0.0.0', 'pkg:npm/expo-camera@58.0.0', 'pkg:npm/expo-modules-core@3.0.0', 'pkg:npm/expo@58.1.0', 'pkg:npm/invariant@2.2.4'])
  assert.deepEqual(sbom.components.find((c) => c.name === 'expo-camera').licenses, [{ license: { name: 'MIT' } }])
  assert.deepEqual(sbom.components.find((c) => c.group === '@steuereule'), { type: 'library', 'bom-ref': 'pkg:npm/%40steuereule/core@0.0.0', group: '@steuereule', name: 'core', version: '0.0.0', purl: 'pkg:npm/%40steuereule/core@0.0.0', licenses: [] })
  const dependsOn = Object.fromEntries(sbom.dependencies.map((d) => [d.ref, d.dependsOn]))
  assert.deepEqual(dependsOn['pkg:npm/%40steuereule/mobile-web@2.0.0'], ['pkg:npm/%40steuereule/core@0.0.0', 'pkg:npm/expo-camera@58.0.0', 'pkg:npm/expo@58.1.0'])
  assert.deepEqual(dependsOn['pkg:npm/expo-modules-core@3.0.0'], ['pkg:npm/invariant@2.2.4'])
  assert.equal(sbom.metadata.component.version, '2.0.0')
})

test('an empty dependency tree is refused, never written as an SBOM', () => {
  assert.throws(() => appSbom([{ name: '@steuereule/mobile-web', dependencies: {} }], sbomOptions({})), /refusing an empty SBOM/)
  assert.throws(() => appSbom([], sbomOptions({})), /exactly one project/)
})

test('a package URL percent-encodes the scope', () => {
  assert.equal(npmPurl('@expo/vector-icons', '15.0.0'), 'pkg:npm/%40expo/vector-icons@15.0.0')
  assert.equal(npmPurl('react', '19.3.0'), 'pkg:npm/react@19.3.0')
})
