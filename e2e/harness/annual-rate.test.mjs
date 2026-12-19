import assert from 'node:assert/strict'
import test from 'node:test'
import { selectAnnualRate } from './annual-rate.mjs'

// The official rate saves directly from the chip. There is no second write on blur.
function immediateSave(overrides = {}) {
  const response = (year, person = 'A') => ({
    url: () => 'http://localhost/v1/steuerjahre/' + year + '/ch-lohnausweis/wechselkurs?person=' + person,
    request: () => ({ method: () => 'PUT' }),
    ok: () => true,
    json: async () => ({ exchangeRate: { month: '2025', mode: 'jahresdurchschnitt', rate: 1.065, ...overrides } }),
  })
  let listening
  return {
    waitForResponse(match) {
      return new Promise(resolve => {
        listening = () => {
          assert.equal(match(response(2024, 'B')), false)
          assert.equal(match(response(2025)), false)
          const right = response(2025, 'B')
          assert.equal(match(right), true)
          resolve(right)
        }
      })
    },
    getByTestId(id) {
      assert.equal(id, 'ch-wechselkurs-jahresdurchschnitt')
      return { click: async () => listening() }
    },
  }
}

test('the first annual rate response is observed even if it arrives during the click', async () => {
  await selectAnnualRate(immediateSave(), 2025, 'B', 1.065)
})

test('a different year, month mode or rate in the saved certificate fails the scenario', async () => {
  for (const mismatch of [{ month: '2024' }, { mode: 'amtlich' }, { rate: 1.045 }]) {
    await assert.rejects(selectAnnualRate(immediateSave(mismatch), 2025, 'B', 1.065), /annual rate/)
  }
})
