import assert from 'node:assert/strict'
import test from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { answerCodePromptInBrowser, enrolSecondFactor } from './second-factor.mjs'

test('browser sign-in shares the verification limit with API enrolments', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_800_000_000_000 })
  const api = {
    post: async () => ({
      ok: () => true,
      json: async () => ({ totpURI: 'otpauth://totp/test?secret=AAAAAAAAAAAAAAAA' }),
    }),
  }
  const email = 'fixture@example.invalid'
  const sent = []
  const page = {
    locator: () => ({
      waitFor: async () => {},
      fill: async () => sent.push('filled'),
      click: async () => sent.push('submitted'),
    }),
  }
  await enrolSecondFactor(api, email, 'fixture', 'test')
  await answerCodePromptInBrowser(page, email)
  await enrolSecondFactor(api, 'other@example.invalid', 'fixture', 'test')
  const last = answerCodePromptInBrowser(page, email)
  await setImmediate()
  assert.deepEqual(sent, ['filled', 'submitted'])
  t.mock.timers.tick(10_250)
  await last
  assert.deepEqual(sent, ['filled', 'submitted', 'filled', 'submitted'])
})
