// Opt-in through a fresh local synthetic account, with no external providers.
import assert from 'node:assert/strict'
import { SCENARIO_1_LENA as employee } from '../fixtures/scenarios-2025.fixture.mjs'
import { answerBasis, chooseTopics, fillTopic, leaveStrom, runStandaloneScenario, selectTaxYear2025, waitForStromStep } from '../scenarios/helpers/scenario-harness.mjs'
import { startPersona, completeCommute, completeLstbSettled } from '../scenarios/helpers/persona-steps.mjs'

async function saveAndCheckCents(page, expected) {
  const [response] = await Promise.all([
    page.waitForResponse(r => r.request().method() === 'PUT' && new URL(r.url()).pathname === '/v1/steuerjahre/2025/kapital/bescheinigungen'),
    page.getByTestId('banks-save').click(),
  ])
  assert.ok(response.ok())
  const request = response.request()
  assert.equal(request.headers()['x-tax-money'], 'minor-v1')
  assert.equal(response.headers()['x-tax-money'], 'minor-v1')
  for (const body of [request.postDataJSON(), await response.json()]) {
    assert.deepEqual(body.certificates.map(row => [row.kapitalertraege, row.kapitalertragsteuer]),
      expected.map(([gross, tax]) => [{ cent: gross }, { cent: tax }]))
    for (const row of body.certificates) {
      for (const field of ['sparerPauschbetrag', 'solidaritaetszuschlag', 'kirchensteuer']) {
        assert.deepEqual(row[field], { cent: 0 })
      }
    }
  }
}

async function review(browser, origin) {
  const { ctx, page } = await startPersona(browser, origin, 'return-review', {
    ...employee.profile, password: employee.password, email: `du+review-${Date.now()}@beispiel.de`,
  }, 's')
  const id = name => page.getByTestId(name)
  const click = name => id(name).click()
  const bank = async (index, name, income, withheld) => {
    const row = { name, kapitalertraege: income, sparerPauschbetrag: '0', kapitalertragsteuer: withheld, solidaritaetszuschlag: '0', kirchensteuer: '0' }
    for (const [field, value] of Object.entries(row)) await id(`bank-${index}-${field}`).fill(value)
  }
  await selectTaxYear2025(page)
  await click('cockpit-interview')
  await answerBasis(page, employee.interview)
  await completeLstbSettled(page, employee.lstb)
  await completeCommute(page, employee.commute)
  await chooseTopics(page, ['einkuenfte'], { einkuenfte: 'Kapitalerträge' })
  await fillTopic(page, 'einkuenfte', { 'kap-depot': 'Deutscher Broker' })
  await waitForStromStep(page, 'kapital')
  await click('banks-edit')
  await bank(0, 'Nord', '120', '25,01')
  await click('banks-add')
  await bank(1, 'Süd', '130', '30,02')
  await page.getByText(/55,03/).waitFor()
  await saveAndCheckCents(page, [[12000, 2501], [13000, 3002]])
  await id('banks-edit').waitFor()
  await page.reload({ waitUntil: 'networkidle' })
  await click('banks-edit')
  assert.equal(await id('bank-1-name').inputValue(), 'Süd')
  await id('bank-1-kapitalertragsteuer').fill('30,09')
  await page.getByText(/55,10/).waitFor()
  await click('bank-0-remove')
  await saveAndCheckCents(page, [[13000, 3009]])
  await id('banks-edit').waitFor()
  await click('banks-edit')
  assert.equal(await id('bank-0-name').inputValue(), 'Süd')
  assert.equal(await id('bank-0-kapitalertragsteuer').inputValue(), '30,09')
  await page.getByText('Änderungen verwerfen', { exact: true }).click()
  await leaveStrom(page)
  await page.getByRole('tab', { name: 'Belege' }).click()
  await click('review-evidence')
  await page.getByText(/Süd · A · 130,00/).waitFor()
  await page.getByText(/11 .*DE BW/).waitFor()
  assert.equal(await page.getByText(/Nord · A/).count(), 0)
  assert.equal(await page.getByText(/Jahresrente/).count(), 0)
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
  await ctx.close()
}

await runStandaloneScenario('Mobile bank certificates and receipt review', review)
