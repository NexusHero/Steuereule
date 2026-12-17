// #450 5C — the printout end to end without Stripe keys: pay (fake provider, D7), the "paid" event
// arriving on the real webhook endpoint, then both downloads. Needs the API started with
// PAYMENT_FAKE_PROVIDER=1 (refused in production) and no Stripe keys.
import { launchBrowser, closeBrowser, newContextAtBreakpoint, guardAgainst429 } from '../harness/browser.mjs'
import { startStack } from '../harness/stack.mjs'
import { fail } from '../harness/rate-limit.mjs'
import { whereEmail } from '../harness/email-hash.mjs'
import { downloadWithStepUp } from '../harness/step-up.mjs'
import { createAccount, call, answer, putLstb, putPrintableBasics, browserLogin, until } from '../harness/api-account.mjs'
import { readFile } from 'node:fs/promises'
import { deliverFakePaymentEvent, latestFakeCheckoutSession } from '../harness/fake-payment.mjs'

const TAG = 'printout-unlock'
const YEAR = 2025

async function main() {
  const { apiOrigin, webOrigin, sql, stop } = await startStack()
  const browser = await launchBrowser()
  try {
    const user = await createAccount({ apiOrigin, webOrigin, sql, tag: TAG })
    const api = user.api
    await putPrintableBasics(api, { firstName: 'Mara', lastName: 'Druckfrisch' })
    await answer(api, YEAR, [['job', 'Angestellt'], ['ausland', 'Nein'], ['kinder', 'Nein'], ['familienstand', 'Ledig'], ['dhf', 'Nein'], ['umzug', 'Nein'], ['abfindung', 'Nein'], ['lohnersatz', 'Nein'], ['nebenjob', 'Nein'], ['einkuenfte', 'Nein'], ['spenden', 'Nein'], ['kv-pv', 'Nein'], ['riester', 'Nein']])
    await putLstb(api, YEAR, 45_000, 6_100, 9_200)
    await call(api, 'PUT', `/v1/steuerjahre/${YEAR}/arbeitsweg`, { workdays: [1, 2, 3, 4, 5], vacationDays: 30, sickDays: 5, homeOfficeDays: 0, oneWayKm: 12, transport: 'pkw', workplace: null })
    const check = await call(api, 'GET', `/v1/steuerjahre/${YEAR}/ausdruck/pruefung`)
    if (check.missing.length > 0) fail(`the persona must be printable, still missing: ${check.missing.join(', ')}`)
    if ((await call(api, 'GET', `/v1/steuerjahre/${YEAR}/freischaltung`)).status !== 'offen') fail('with the fake provider the unlock must be "offen" before paying')

    const ctx = await newContextAtBreakpoint(browser, 'l', { acceptDownloads: true })
    const page = await ctx.newPage()
    guardAgainst429(page, fail, '/api/auth/')
    await browserLogin(page, webOrigin, user.email, TAG)

    // A character the forms' font cannot print (outside WinAnsi, here „Ł“) is named before payment, through the real
    // check, instead of failing with a 500 (found by the signed-in ZAP scan). Put back afterwards, the persona prints.
    const commute = { workdays: [1, 2, 3, 4, 5], vacationDays: 30, sickDays: 5, homeOfficeDays: 0, oneWayKm: 12, transport: 'pkw' }
    await call(api, 'PUT', `/v1/steuerjahre/${YEAR}/arbeitsweg`, { ...commute, workplace: 'Łódź' })
    const unprintable = await call(api, 'GET', `/v1/steuerjahre/${YEAR}/ausdruck/pruefung`)
    if (!unprintable.missing.includes('nichtDruckbar.anlN.wegOrt')) fail(`a workplace with „Ł“ should be named as not printable, got ${unprintable.missing.join(', ')}`)
    await page.goto(`${webOrigin}/app/steuerjahr/${YEAR}/ausdruck`, { waitUntil: 'networkidle' })
    const hint = page.locator('[data-testid="ausdruck-nicht-druckbar"]')
    await hint.waitFor({ state: 'visible', timeout: 15_000 }).catch(() => fail('the printout screen should name the field it cannot print'))
    if (!(await hint.innerText()).includes('Arbeitsort')) fail(`the hint should name the field by its label, got "${await hint.innerText()}"`)
    await call(api, 'PUT', `/v1/steuerjahre/${YEAR}/arbeitsweg`, { ...commute, workplace: null })
    if ((await call(api, 'GET', `/v1/steuerjahre/${YEAR}/ausdruck/pruefung`)).missing.length > 0) fail('without the „Ł“ the persona must be printable again')
    console.log(`[${TAG}] ✅ ausdruck-nicht-druckbar — an unprintable character is named before payment, by its field`)

    await page.goto(`${webOrigin}/app/steuerjahr/${YEAR}/ausdruck`, { waitUntil: 'networkidle' })

    // Back from a cancelled checkout: the page says nothing was paid (WEB-1: the app reads the API's parameter).
    // The parameter name and values are PAYMENT_RETURN_PARAM / PAYMENT_RETURN in packages/core (payment-return.ts).
    await page.goto(`${webOrigin}/app/steuerjahr/${YEAR}/ausdruck?zahlung=abbruch`, { waitUntil: 'networkidle' })
    await page.getByText('Die Zahlung wurde abgebrochen, es wurde nichts bezahlt.', { exact: false }).waitFor({ state: 'visible', timeout: 15_000 })
    console.log(`[${TAG}] ✅ abbruch — the cancelled return trip says nothing was paid`)

    // Locked until paid: the download button is absent, paying is offered with the price (WEB-16).
    const pay = page.locator('[data-testid="ausdruck-bezahlen"]')
    await pay.waitFor({ state: 'visible', timeout: 15_000 })
    if ((await page.locator('[data-testid="ausdruck-herunterladen"]').count()) !== 0) fail('before paying there must be no download button')
    const priceText = (await page.locator('[data-testid="ausdruck-preis"]').textContent())?.replace(/\u00a0/g, ' ') ?? ''
    if (!priceText.includes('34,99 €')) fail(`the price must be shown before the redirect (fake provider: 34,99 €), got "${priceText}"`)
    await pay.click()
    await page.waitForURL((u) => u.pathname.endsWith(`/ausdruck`) && u.search.includes('zahlung=erfolg'), { timeout: 15_000 })
    console.log(`[${TAG}] ✅ ausdruck-bezahlen — checkout returned to the success URL`)

    // The webhook is late: the page says the payment is being confirmed, and paying again is not possible.
    await page.getByText('Deine Zahlung wird bestätigt.', { exact: false }).waitFor({ state: 'visible', timeout: 15_000 })
    if ((await pay.getAttribute('aria-disabled')) !== 'true') fail('while the payment is being confirmed the pay button must be disabled')
    if ((await page.getByText('Zahlung bestätigt', { exact: false }).count()) !== 0) fail('before the webhook the page must not say the payment is confirmed')
    console.log(`[${TAG}] ✅ erfolg, webhook late — "Zahlung wird bestätigt", pay button disabled`)

    // The paid event arrives like Stripe's: signed, on the real webhook endpoint.
    const sessionId = latestFakeCheckoutSession(sql, { taxYear: YEAR, tier: 'standard' }, fail)
    const bad = await deliverFakePaymentEvent(api, apiOrigin, sessionId, { signature: 'wrong' })
    if (bad.status() !== 401) fail(`a wrong signature must be refused with 401, got ${bad.status()}`)
    if ((await call(api, 'GET', `/v1/steuerjahre/${YEAR}/freischaltung`)).status !== 'offen') fail('a refused webhook must not unlock')
    const good = await deliverFakePaymentEvent(api, apiOrigin, sessionId)
    if (!good.ok()) fail(`the paid event must be accepted, got ${good.status()}`)
    await until(async () => (await call(api, 'GET', `/v1/steuerjahre/${YEAR}/freischaltung`)).status, 'freigeschaltet', 'the paid event must unlock the year')
    console.log(`[${TAG}] ✅ webhook — a wrong signature is refused, the signed paid event unlocks the year`)

    // Without a reload the page polls and turns to "paid" with the download.
    await page.getByText(`Zahlung bestätigt: ${YEAR} ist freigeschaltet.`).waitFor({ state: 'visible', timeout: 20_000 })
    if ((await page.getByText('Deine Zahlung wird bestätigt.', { exact: false }).count()) !== 0) fail('once paid the confirming text must be gone')
    console.log(`[${TAG}] ✅ erfolg — the page turned to "Zahlung bestätigt" without a reload`)

    // API-4: a second checkout for the paid year is refused.
    const again = await api.post(`/v1/steuerjahre/${YEAR}/ausdruck/checkout`)
    if (again.status() !== 409) fail(`a checkout for a paid year must be refused with 409, got ${again.status()}`)
    console.log(`[${TAG}] ✅ checkout — refused for a paid year`)

    const download = page.locator('[data-testid="ausdruck-herunterladen"]')
    await download.waitFor({ state: 'visible', timeout: 15_000 })
    const viewport = page.viewportSize()
    for (const width of [320, 390, 768, 1280]) {
      await page.setViewportSize({ width, height: 800 })
      const editableButton = page.locator('[data-testid="ausdruck-herunterladen-bearbeitbar"]')
      await editableButton.scrollIntoViewIfNeeded()
      const primary = await download.boundingBox()
      const secondary = await editableButton.boundingBox()
      if (!primary || !secondary || secondary.y - primary.y - primary.height < 8) fail(`PDF actions touch at ${width}px`)
      const toggle = page.locator('[data-testid="glass-form-preview-toggle"]')
      const box = await toggle.boundingBox()
      if (!box || box.x < 0 || box.x + box.width > width) fail(`Form preview exceeds ${width}px`)
      if (width <= 390) {
        const card = await page.locator('[data-testid="glass-form-preview-collapsed"]').boundingBox()
        if (!card || card.height > 240) fail(`Form preview text collapsed into a narrow column at ${width}px`)
      }
    }
    if (viewport) await page.setViewportSize(viewport)
    // The printout takes the step-up (audit 2026-12-02): age the session past the window, so the first download
    // must pass through the real password dialog; the later ones ride on the grant it records.
    sql(`UPDATE "Session" SET "createdAt" = now() - interval '10 minutes' WHERE "userId" = (SELECT id FROM "User" WHERE ${whereEmail(user.email)})`)
    const file = await downloadWithStepUp(page, download)
    if ((await page.locator('[data-testid="ausdruck-stepup"]').count()) !== 0) fail('the step-up block must be gone after the download')
    const bytes = await readFile(await file.path())
    if (file.suggestedFilename() !== `steuererklaerung-${YEAR}.pdf`) fail(`unexpected file name ${file.suggestedFilename()}`)
    if (bytes.subarray(0, 5).toString('latin1') !== '%PDF-' || bytes.length < 20_000) fail(`the download is no printout PDF (${bytes.length} bytes)`)
    console.log(`[${TAG}] ✅ ausdruck-herunterladen — ${file.suggestedFilename()}, ${bytes.length} bytes`)

    const editable = page.locator('[data-testid="ausdruck-herunterladen-bearbeitbar"]')
    const editableFile = await downloadWithStepUp(page, editable)
    if (editableFile.suggestedFilename() !== `steuererklaerung-${YEAR}-bearbeitbar.pdf`) fail(`unexpected editable file name ${editableFile.suggestedFilename()}`)
    console.log(`[${TAG}] ✅ ausdruck-herunterladen-bearbeitbar — ${editableFile.suggestedFilename()}`)

    // The summary alone: the same pages that lead the printout, without the Vordrucke, so a smaller file.
    const summary = page.locator('[data-testid="ausdruck-herunterladen-zusammenfassung"]')
    const summaryFile = await downloadWithStepUp(page, summary)
    const summaryBytes = await readFile(await summaryFile.path())
    if (summaryFile.suggestedFilename() !== `steuereule-zusammenfassung-${YEAR}.pdf`) fail(`unexpected summary file name ${summaryFile.suggestedFilename()}`)
    if (summaryBytes.subarray(0, 5).toString('latin1') !== '%PDF-' || summaryBytes.length >= bytes.length) fail(`the summary should be a PDF smaller than the printout (${summaryBytes.length} of ${bytes.length} bytes)`)
    console.log(`[${TAG}] ✅ ausdruck-herunterladen-zusammenfassung — ${summaryFile.suggestedFilename()}, ${summaryBytes.length} bytes`)

    // API-4: a refund takes the unlock back.
    const refund = await deliverFakePaymentEvent(api, apiOrigin, sessionId, { kind: 'erstattet' })
    if (!refund.ok()) fail(`the refund event must be accepted, got ${refund.status()}`)
    await until(async () => (await call(api, 'GET', `/v1/steuerjahre/${YEAR}/freischaltung`)).status, 'offen', 'a refund must take the unlock back')
    console.log(`[${TAG}] ✅ refund — the unlock is taken back`)

    await ctx.close()
    await api.dispose()
    console.log(`[${TAG}] PASS — #450 5C pay → unlock → download verified without Stripe keys.`)
  } finally {
    await closeBrowser(browser)
    await stop()
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
