import assert from 'node:assert/strict'
import { renderTextPdf } from '../../fixtures/synthetic-documents.mjs'

/** In a synthetic account only. The marker stores a date and snapshot, never transmits. */
export async function reviewAfterPrint(browser, page, origin) {
  const id = name => page.getByTestId(name)
  await page.goto(origin + '/app', { waitUntil: 'networkidle' })
  await id('cockpit-abgabe-marke-toggle').click()
  await id('cockpit-abgabe-datum').fill('10.03.2026')
  await id('cockpit-abgabe-abgegeben').click()
  await id('cockpit-abgabe-marke-stand').filter({ hasText: '10.03.2026' }).waitFor()
  await id('cockpit-correction').click()
  await id('cockpit-abgabe-datum').fill('12.03.2026')
  await id('cockpit-abgabe-abgegeben').click()
  await id('cockpit-abgabe-marke-stand').filter({ hasText: '12.03.2026' }).waitFor()
  console.log('Correction recorded in the cockpit')
  await page.goto(origin + '/app/verlauf/2025', { waitUntil: 'networkidle' })
  await id('compare-open').click()
  const writes = []
  page.on('request', request => {
    if (request.method() !== 'GET' && request.url().includes('/v1/')) writes.push(request.method())
  })
  for (const [source, heading, amount] of [
    ['eule', 'Steuerberechnung 2025', '4.000,45'],
    ['advisor', 'Steuerberechnung 2025', '4.100,45'],
    ['office', 'Bescheid für 2025', '4.200,45'],
  ]) {
    const buffer = await renderTextPdf(browser, [heading, 'Einkommensteuer 12.000,00', 'Lohnsteuer 8.000', 'Anrechenbare Steuern 8.640', 'Vorauszahlungen ' + amount, 'Nachzahlung 0,00'])
    await id('compare-' + source + '-input').setInputFiles({ name: source + '.pdf', mimeType: 'application/pdf', buffer })
    await page.getByText(/Ich habe Jahr und Personen geprüft/).click()
    await id('compare-vorauszahlungen').filter({ hasText: amount }).waitFor()
  }
  assert.match(await id('compare-lohnsteuer').innerText(), /8\.000/)
  assert.match(await id('compare-anrechnung').innerText(), /8\.640/)
  const lines = await id('compare-vorauszahlungen').innerText()
  for (const amount of ['4.000,45', '4.100,45', '4.200,45']) assert.ok(lines.includes(amount))
  await id('compare-open').click()
  await id('compare-open').click()
  assert.equal(await id('compare-vorauszahlungen').count(), 0)
  assert.deepEqual(writes, [])
  console.log('Three distinct PDF values read on the device and cleared without uploading')
}
