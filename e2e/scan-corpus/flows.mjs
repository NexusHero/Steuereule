// #450 Teil 3C — the scan flows around the corpus, as a CI gate:
//  * upload in the Eule chat: the LStB draft card appears, "Maske prüfen" leads to the mask;
//  * upload in the tab Belege: the original lands encrypted in the inbox;
//  * an OCR photo: every field has to be confirmed on its own before "Werte übernehmen" is possible;
//  * tab switch: the staged draft stays; reload: see the note below;
//  * deleting the receipt removes the encrypted file (crypto-shredding of the account key is the
//    account deletion, covered in e2e/account/account-security.mjs).
//
// Reload: #443 decision 13 says a scanned draft is gone after a reload; #444 made it reload-proof
// through the advisor messages (useLstbScan "rehydrate"). This gate pins the shipped #444 behaviour
// — the draft comes back and is still not written — and the contradiction is listed in the PR.
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { launchBrowser, closeBrowser, newContextAtBreakpoint, guardAgainst429 } from '../harness/browser.mjs'
import { startStack } from '../harness/stack.mjs'
import { fail } from '../harness/rate-limit.mjs'
import { createAccount, call, answer, browserLogin, until } from '../harness/api-account.mjs'
import { waitForNetworkQuiet } from '../scenarios/helpers/scenario-harness.mjs'
import { whereEmail } from '../harness/email-hash.mjs'

const TAG = 'scan-flows'
const HERE = dirname(fileURLToPath(import.meta.url))
const YEAR = 2025
const file = async (name, mimeType) => ({ name, mimeType, buffer: await readFile(join(HERE, 'files', name)) })

async function main() {
  const { apiOrigin, webOrigin, sql, stop } = await startStack()
  const browser = await launchBrowser()
  try {
    const user = await createAccount({ apiOrigin, webOrigin, sql, tag: TAG })
    const api = user.api
    await answer(api, YEAR, [['job', 'Angestellt'], ['ausland', 'Nein'], ['kinder', 'Nein'], ['familienstand', 'Ledig']])
    const ctx = await newContextAtBreakpoint(browser, 'l')
    const page = await ctx.newPage()
    guardAgainst429(page, fail, '/api/auth/')
    await browserLogin(page, webOrigin, user.email, TAG)
    const lstb = async () => call(api, 'GET', `/v1/steuerjahre/${YEAR}/lstb`)
    const banner = page.locator('[data-testid="lstb-scan-draft-banner"]')
    const openMask = async () => {
      await page.goto(`${webOrigin}/app/steuerjahr/${YEAR}/lstb`, { waitUntil: 'networkidle' })
      await page.locator('[data-testid="lstb-scan-card"]').waitFor({ state: 'visible', timeout: 15_000 })
    }

    // POST /v1/belege/parse allows 15 per minute and the corpus metrics run right before this gate:
    // start after a full quiet window instead of inheriting their bucket.
    console.log(`[${TAG}] waiting 61000 ms so the parse bucket of the previous gate has emptied`)
    await page.waitForTimeout(61_000)

    // --- Tab Belege: the original is stored, encrypted, in the inbox ------------------------------
    await page.goto(`${webOrigin}/app/belege`, { waitUntil: 'networkidle' })
    await page.locator('[data-testid="belege-file-input"]').setInputFiles(await file('sap-digital.pdf', 'application/pdf'))
    const card = page.locator('[data-testid^="receipt-preview-"]').first()
    await card.waitFor({ state: 'visible', timeout: 30_000 })
    const inboxId = (await card.getAttribute('data-testid')).replace('receipt-preview-', '')
    // The ciphertext lies in the receipt bucket (ADR-0123); the row names its object and keeps IV and tag.
    const stored = sql(`SELECT count(*) FROM "BelegDatei" WHERE "belegId" = '${inboxId}' AND "objektSchluessel" <> '' AND length("iv") = 12 AND length("authTag") = 16`).trim()
    if (stored !== '1') fail(`the uploaded original must be stored encrypted, found ${stored} file row(s)`)
    console.log(`[${TAG}] ✅ Belege — the PDF is in the inbox, stored as cipher text in the bucket`)

    // --- Eule chat: attach the LStB, the draft card shows up --------------------------------------
    // The chat works on the tax year chosen in the cockpit; the document is a 2025 one.
    await page.goto(`${webOrigin}/app`, { waitUntil: 'networkidle' })
    await page.getByTestId('cockpit-year').click()
    await page.locator(`[data-testid="jahr-${YEAR}"]`).click()
    await page.getByRole('tab', { name: 'Eule' }).click()
    // The year switch reloads the owl's session and cards; a click while they arrive can land on a
    // screen that is rebuilt right after, closing the panel again. Wait, and try once more if so.
    await page.locator('[data-testid="advisor-chat-input"]').waitFor({ state: 'visible', timeout: 20_000 })
    await waitForNetworkQuiet(page)
    const panel = page.locator('[data-testid="advisor-receipt-panel"]')
    for (let attempt = 0; attempt < 3 && !(await panel.isVisible()); attempt += 1) {
      await page.locator('[data-testid="advisor-receipt-attach-btn"]').click()
      await panel.waitFor({ state: 'visible', timeout: 5_000 }).catch(() => {})
    }
    await panel.waitFor({ state: 'visible', timeout: 5_000 }).catch(() => fail('the receipt panel should open from the paper clip in the owl chat'))
    await page.locator('[data-testid="advisor-receipt-file-input"]').setInputFiles(await file('datev-digital.pdf', 'application/pdf'))
    await page.locator('[data-testid="advisor-lstb-scan-card"]').waitFor({ state: 'visible', timeout: 60_000 })
    for (const field of ['bruttoarbeitslohn', 'lohnsteuer', 'sozialversicherung']) {
      await page.locator(`[data-testid="advisor-lstb-scan-row-${field}"]`).waitFor({ state: 'visible', timeout: 10_000 })
    }
    if ((await lstb()).bruttoarbeitslohn?.value) fail('Zero-Write: the chat upload must not write the LStB')
    await page.locator('[data-testid="advisor-lstb-scan-review"]').click()
    await banner.waitFor({ state: 'visible', timeout: 15_000 })
    console.log(`[${TAG}] ✅ Eule chat — the LStB draft card shows three fields, "Maske prüfen" opens the staged mask`)
    await page.locator('[data-testid="lstb-scan-discard"]').click()
    // WEB-37/WEB-38: the action asks first; confirm it.
    await page.locator('[data-testid="rueckfrage-lstbDiscardDraft-confirm"]').click()
    await banner.waitFor({ state: 'detached', timeout: 15_000 })

    // --- An OCR photo: confirm field by field --------------------------------------------------------
    await openMask()
    await page.locator('[data-testid="lstb-scan-file-input"]').setInputFiles(await file('datev-foto-komprimiert.jpg', 'image/jpeg'))
    await banner.waitFor({ state: 'visible', timeout: 90_000 })
    const apply = page.locator('[data-testid="lstb-scan-apply"]')
    const confirms = page.locator('[data-testid^="lstb-confirm-field-"]')
    // The banner can show before the staged fields render their check buttons.
    await page.waitForFunction(() => document.querySelectorAll('[data-testid^="lstb-confirm-field-"]').length >= 3, null, { timeout: 15_000 }).catch(() => {})
    if ((await confirms.count()) !== 3) fail(`OCR values are never green: all three fields must ask for a check, ${await confirms.count()} do`)
    for (let left = 3; left > 0; left--) {
      if (!(await apply.isDisabled())) fail(`"Werte übernehmen" must stay locked while ${left} field(s) are unconfirmed`)
      await confirms.first().click()
      await page.waitForFunction((n) => document.querySelectorAll('[data-testid^="lstb-confirm-field-"]').length < n, left, { timeout: 10_000 })
    }
    // Further lines the photo staged (Zeile 22a, 23a, …) ask for their own check before the values can be taken over.
    const PENDING = '[data-testid^="lstb-confirm-field-"], [data-testid^="lstb-confirm-line-"]'
    const confirmPending = async () => {
      const pending = page.locator(PENDING)
      for (let guard = 0; guard < 25 && (await pending.count()) > 0; guard++) {
        const before = await pending.count()
        await pending.first().click()
        await page.waitForFunction(([sel, n]) => document.querySelectorAll(sel).length < n, [PENDING, before], { timeout: 10_000 })
      }
    }
    await confirmPending()
    if (await apply.isDisabled()) fail('"Werte übernehmen" must unlock once every field is confirmed')
    console.log(`[${TAG}] ✅ OCR photo — three fields to confirm one by one, apply unlocks only after the last`)

    // --- Tab switch keeps the draft; reload brings it back unwritten ----------------------------------
    // The mask is a modal sheet: close it, switch to Belege and back, open the LStB tile again.
    await page.locator('[data-testid="sheet-schliessen"]').click()
    await page.locator('[data-testid="sheet-schliessen"]').waitFor({ state: 'detached', timeout: 10_000 })
    await page.getByRole('tab', { name: 'Belege' }).click()
    await page.waitForURL((u) => u.pathname === '/app/belege', { timeout: 10_000 })
    await page.getByRole('tab', { name: 'Cockpit' }).click()
    await page.locator('[data-testid="cockpit-kachel-lstb"]').click()
    await banner.waitFor({ state: 'visible', timeout: 15_000 })
    if ((await lstb()).bruttoarbeitslohn?.value) fail('Zero-Write: a tab switch must not write the draft')
    console.log(`[${TAG}] ✅ tab switch — the staged draft is still there, nothing written`)
    await page.reload({ waitUntil: 'networkidle' })
    await banner.waitFor({ state: 'visible', timeout: 15_000 })
    if ((await lstb()).bruttoarbeitslohn?.value) fail('Zero-Write: a reload must not write the draft')
    console.log(`[${TAG}] ✅ reload — the draft is restored from the advisor messages (#444) and still not written`)

    // Take it over, then delete the receipt behind it.
    // The restored draft asks for its checks again, the further lines included.
    await confirmPending()
    await apply.click()
    await until(async () => (await lstb()).bruttoarbeitslohn?.value, 54_320, 'the confirmed draft must be stored', 20_000)
    const receiptId = sql(`SELECT id FROM "Beleg" WHERE "userId" = (SELECT id FROM "User" WHERE ${whereEmail(user.email)}) ORDER BY "createdAt" DESC LIMIT 1`).trim()
    await page.goto(`${webOrigin}/app/belege`, { waitUntil: 'networkidle' })
    await page.locator(`[data-testid="receipt-delete-${receiptId}"]`).click()
    // The receipt filled the LStB, so the app asks whether its values go too (ADR-0097); keep them here.
    await page.locator(`[data-testid="receipt-delete-frage-${receiptId}"]`).waitFor({ state: 'visible', timeout: 10_000 })
    await page.locator(`[data-testid="receipt-delete-nur-beleg-${receiptId}"]`).click()
    await page.locator(`[data-testid="receipt-preview-${receiptId}"]`).waitFor({ state: 'detached', timeout: 15_000 })
    const left = sql(`SELECT count(*) FROM "BelegDatei" WHERE "belegId" = '${receiptId}'`).trim()
    if (left !== '0') fail(`deleting the receipt must remove its encrypted file, ${left} row(s) left`)
    const fetchRes = await api.get(`/v1/belege/${receiptId}/datei`)
    if (fetchRes.ok()) fail('a deleted receipt must not be downloadable any more')
    if ((await lstb()).bruttoarbeitslohn?.value !== 54_320) fail('deleting the receipt must keep the confirmed LStB values')
    console.log(`[${TAG}] ✅ delete — asked about the values, receipt only: the encrypted file is gone, the confirmed values stay`)

    await ctx.close()
    await api.dispose()
    console.log(`[${TAG}] PASS — #450 3C scan flows verified with the synthetic corpus.`)
  } finally {
    await closeBrowser(browser)
    await stop()
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
