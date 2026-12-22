// Supplementary UI test for REQ-001, outside the real-stack acceptance scenarios.
// This substitutes receipt fields. It tests the response to a contradiction,
// not the receipt pipeline itself. Authentication, estimates, writes and undo are real.
import assert from 'node:assert/strict'
import { launchBrowser, closeBrowser, newContextAtBreakpoint, guardAgainst429 } from '../harness/browser.mjs'
import { startStack } from '../harness/stack.mjs'
import { fail } from '../harness/rate-limit.mjs'
import { createAccount, call, answer, browserLogin, until } from '../harness/api-account.mjs'
import { selectTaxYear2025 } from '../scenarios/helpers/scenario-harness.mjs'

const tag = 'cockpit-review'
const year = 2025
const base = `/v1/steuerjahre/${year}`
const swiss = base + '/ch-lohnausweis'
const rental = base + '/vermietung'

async function prepare(api) {
  await answer(api, year, [
    ['job', 'Angestellt'], ['ausland', 'Ja, in die Schweiz'], ['de-job', 'Nur in der Schweiz'],
    ['ch-wohnsitz', 'Deutschland'], ['ch-nichtrueckkehrtage', '0'], ['kinder', 'Nein'], ['familienstand', 'Ledig'],
  ])
  for (const [field, value] of [['lohn', 36000], ['bruttolohn-total', 36000], ['ahv-beitraege', 2304],
    ['berufliche-vorsorge', 1800], ['nettolohn', 31896], ['quellensteuer', 1620]]) {
    await call(api, 'PUT', swiss + '/' + field, { kind: 'erfasst', value })
  }
  await call(api, 'PUT', swiss + '/wechselkurs', { month: '2025', rate: 1.065, mode: 'jahresdurchschnitt' })
  await call(api, 'PUT', swiss + '/n-gre', {
    familienzulagenChf: 2400, krankentaggeldChf: 0, pkArbeitnehmerChf: 1800, pkArbeitgeberChf: 1800,
    pkArbeitgeberGesamtChf: 1800, nbuvArbeitgeberProzent: 0, krankentaggeldArbeitgeberProzent: 0, specialCases: false,
  })
}

async function inspect(page, api, webOrigin, email) {
  const ui = id => page.getByTestId(id)
  const click = id => ui(id).click()
  const included = async () => (await call(api, 'GET', swiss)).nGre.familienzulagenImBruttolohn
  const rent = async () => (await call(api, 'GET', rental)).properties[0].mieteinnahmen.value
  const evidence = [{ id: 'pay', hasFile: true, filledFields: [
    { screen: 'chLohnausweis', field: 'familienzulagenChf', value: { rappen: 240001 }, taxYear: year, person: 'A', instance: null },
    { screen: 'chLohnausweis', field: 'familienzulagenImBruttolohn', value: 'true', taxYear: year, person: 'A', instance: null },
  ] }]
  let hold
  await page.route(`**/v1/belege/prueffelder/${year}`, async route => {
    if (route.request().method() !== 'GET') return route.continue()
    if (hold) await hold
    const response = await route.fetch()
    assert.equal(response.status(), 200)
    assert.deepEqual(await response.json(), [])
    await route.fulfill({ response, json: evidence })
  })
  await browserLogin(page, webOrigin, email, tag)
  await selectTaxYear2025(page)
  await ui('cockpit-review-now').waitFor()
  const theme = ui('cockpit-theme')
  const before = await theme.getAttribute('aria-label')
  await theme.click()
  await until(async () => (await theme.getAttribute('aria-label')) !== before, true, 'Theme unchanged')
  await theme.click()
  await until(() => theme.getAttribute('aria-label'), before, 'Original theme not restored')

  await click('cockpit-add-receipt')
  const upload = ui('belege-upload-cta')
  await upload.waitFor()
  const box = await upload.boundingBox()
  const viewport = page.viewportSize()
  assert(box, 'Upload action has no visible bounds')
  assert(box.x >= 0 && box.x + box.width <= viewport.width, 'Upload action clipped horizontally')
  assert(box.y >= 0 && box.y + box.height <= viewport.height, 'Upload action clipped vertically')
  await page.getByRole('tab', { name: 'Cockpit' }).click()
  await click('cockpit-review-later')
  await click('cockpit-read')
  await ui('cockpit-reading').waitFor()
  await click('review-allowance-A')
  await ui('cockpit-review-editor').waitFor()
  await ui('cockpit-sources').waitFor()
  await ui('review-scan-warning').waitFor()
  await click('review-extra')
  await ui('review-conflict').waitFor()
  assert.equal(await ui('review-accept').count(), 0)
  assert.equal(await included(), null)
  await click('review-included')
  const previewAmount = async () => {
    const impact = ui('review-impact')
    await impact.waitFor()
    const preview = await impact.innerText()
    assert.match(preview.split('Bisher')[0], /Nachzahlung.*[0-9].*€/s)
    return preview
  }
  await previewAmount()
  assert.equal(await included(), null)
  await click('review-accept')
  await ui('review-undo').waitFor()
  assert.equal(await included(), true)
  const calculation = page.getByText('Rechenweg', { exact: true }).first()
  await calculation.click()
  await ui('cockpit-rechenweg').waitFor()
  await calculation.click()

  const property = (await call(api, 'POST', rental + '/objekte')).properties[0]
  for (const [field, value] of [['mieteinnahmen', 14400], ['anschaffungskosten', 200000], ['baujahr', 1995], ['werbungskosten', 3000]]) {
    await call(api, 'PUT', rental + '/objekte/' + property.id + '/' + field, { kind: 'erfasst', value })
  }
  evidence.length = 0
  evidence.push({ id: 'contract', hasFile: true, pendingFields: [
    { screen: 'vermietung', field: 'mieteinnahmen', value: { cent: 120000 }, taxYear: year, person: 'A', instance: property.id, actionId: 'draft' },
  ] })
  await page.reload()
  await selectTaxYear2025(page)
  await click('cockpit-review-now')
  await click('review-monthly')
  await ui('review-rent').fill('1200')
  await page.setViewportSize({ width: 844, height: 390 })
  await ui('cockpit-beside').waitFor()
  await page.getByText('Zum Cockpit', { exact: true }).first().click()
  await ui('cockpit-review-now').waitFor()
  await until(async () => (await ui('cockpit-beside').boundingBox())?.y >= 0, true, 'Question clipped after going back')
  await click('cockpit-review-now')
  await click('review-monthly')
  await ui('review-rent').fill('1200')
  await page.setViewportSize({ width: 820, height: 1180 })
  await ui('cockpit-stacked').waitFor()
  await page.setViewportSize({ width: 1440, height: 900 })
  await ui('cockpit-beside').waitFor()
  assert.equal(await ui('review-rent').inputValue(), '1200')
  await ui('review-months').fill('13')
  await ui('review-invalid').waitFor()
  assert.equal(await ui('review-accept').count(), 0)
  await ui('review-months').fill('9')
  await ui('review-rent-warning').waitFor()
  const preview = await previewAmount()
  assert.match(preview, /zu deinen Gunsten/)

  // Keep the new receipt response outstanding during the visibility refresh so the lock is observable.
  let resume
  hold = new Promise(resolve => { resume = resolve })
  try {
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })))
    await ui('review-refreshing').waitFor({ timeout: 10000 })
    assert.equal(await ui('review-rent').inputValue(), '1200')
    assert.equal(await ui('review-months').inputValue(), '9')
    assert.equal(await ui('review-accept').isDisabled(), true)
  } finally {
    hold = undefined
    resume()
  }
  await ui('review-refreshing').waitFor({ state: 'hidden' })
  assert.equal(await previewAmount(), preview)
  assert.equal(await rent(), 14400)
  await click('review-accept')
  await ui('review-undo').waitFor()
  await page.setViewportSize({ width: 390, height: 844 })
  await ui('cockpit-stacked').waitFor()
  assert.equal(await rent(), 10800)
  await click('review-undo')
  await click('cockpit-review-now')
  assert.equal(await rent(), 14400)
  await click('review-monthly')
  await click('review-annual')
  assert.equal(await ui('review-months').count(), 0)
  await click('cockpit-review-later')
  await click('cockpit-read')
  await click('cockpit-reading-print')
  await ui('abgabe-zum-ausdruck').waitFor()
}

async function main() {
  const stack = await startStack()
  const browser = await launchBrowser()
  try {
    const { api, email } = await createAccount({ ...stack, tag })
    const ctx = await newContextAtBreakpoint(browser, 's')
    try {
      await prepare(api)
      const page = await ctx.newPage()
      guardAgainst429(page, fail, '/api/auth/')
      await inspect(page, api, stack.webOrigin, email)
      console.log('PASS cockpit review, conflicts, estimate, undo and print handoff')
    } finally {
      await ctx.close()
      await api.dispose()
    }
  } finally {
    await closeBrowser(browser)
    await stack.stop()
  }
}

await main()
