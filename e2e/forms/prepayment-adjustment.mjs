// #652 (§ 37 Abs. 3 EStG, ADR-0119): a self-employed person whose profit has halved enters the notice on income tax
// prepayments and gets the proposal to reduce them, with the new amount of each open due date and the application.
// In the real browser on the real stack; needs SELBSTSTAENDIGE_ENABLED=true, so it runs next to scenario 09b on that
// job's stack (ATTACH mode).
//
// Which due dates are open and how many months of the book are over depend on the day, so the job fixes the server's
// day of the proposal with PREPAYMENT_TODAY=2026-04-01 (refused in production): 10.3. is paid, three dates are open,
// the book of January to March is projected to twelve months.
//
// Seed through the real API: a freelancer (single, church tax „VD“ so the estimate is complete) whose book holds
// 9 000 € of fees for the first quarter, 36 000 € projected to the year. The notice is the one of last year's profit
// of about 72 000 €: 4 × 4 600 €. The page is filled in by hand: the date and the four amounts. Invented data only.
import { launchBrowser, closeBrowser, newContextAtBreakpoint, guardAgainst429, authoredText } from '../harness/browser.mjs'
import { startStack } from '../harness/stack.mjs'
import { fail } from '../harness/rate-limit.mjs'
import { createAccount, call, answer, putPrintableBasics, browserLogin } from '../harness/api-account.mjs'
import { snapshotPage } from '../harness/failure-snapshot.mjs'

const TAG = 'prepayment-adjustment'
const YEAR = 2026
const DAY = '2026-04-01'
const AREA = `/v1/steuerjahre/${YEAR}/selbststaendig`
const PREPAYMENTS = `/v1/steuerjahre/${YEAR}/vorauszahlungen`
const QUARTER_EUR = 4600
const tid = (id) => `[data-testid="${id}"]`
/** Whitespace as the reader sees it: formatEuro puts a no-break space before the euro sign. */
const plain = (text) => text.replace(/\s+/g, ' ').trim()
const euro = (amount) => `${new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 }).format(amount)} €`
const dateDe = (iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`

let pageForSnapshot = null

async function visible(page, id, what, timeout = 15_000) {
  await page
    .locator(tid(id))
    .first()
    .waitFor({ state: 'visible', timeout })
    .catch(() => fail(`${what}: "${id}" should be visible`))
}

async function textOf(page, id) {
  return plain(await authoredText(page.locator(tid(id)).first()))
}

async function main() {
  const { apiOrigin, webOrigin, sql, stop } = await startStack()
  const browser = await launchBrowser()
  try {
    // --- Seed: a freelancer with the first quarter booked --------------------------------------------------------
    const user = await createAccount({ apiOrigin, webOrigin, sql, tag: TAG })
    const api = user.api
    await answer(api, YEAR, [['job', 'Selbstständig'], ['ausland', 'Nein'], ['kinder', 'Nein'], ['familienstand', 'Ledig']])
    await putPrintableBasics(api, { firstName: 'Paula', lastName: 'Lindner' })
    await call(api, 'PUT', AREA, { confirmedKind: 'freiberuf', mode: 'euer', smallBusiness: false, name: 'Lektorat Lindner' })
    await call(api, 'POST', `${AREA}/schnellerfassung`, { totals: [{ key: 'einnahmen_umsatzsteuerpflichtig', amountCents: 900_000 }] })
    const before = await call(api, 'GET', PREPAYMENTS)
    if (before.proposal?.kind !== 'open' || before.proposal.reason !== 'no-notice') fail(`precondition: without a notice the proposal should be open (no-notice), is ${JSON.stringify(before.proposal)}`)
    if (before.nextDueDate !== '2026-06-10') fail(`precondition: the job should fix the day of the proposal at ${DAY} (PREPAYMENT_TODAY), the next due date is ${before.nextDueDate}`)

    // --- The page of the tax year: she types the notice ----------------------------------------------------------
    const ctx = await newContextAtBreakpoint(browser, 'l')
    const page = await ctx.newPage()
    pageForSnapshot = page
    guardAgainst429(page, fail, '/api/auth/')
    await browserLogin(page, webOrigin, user.email, TAG)
    await page.goto(`${webOrigin}/app/steuerjahr/${YEAR}/vorauszahlungen`, { waitUntil: 'networkidle' })
    await visible(page, 'vorauszahlungen', 'The prepayment page')
    if ((await textOf(page, 'vorauszahlungen-vorschlag')) !== 'Noch kein Bescheid eingetragen.') fail(`Without a notice the page should say so, reads „${await textOf(page, 'vorauszahlungen-vorschlag')}“`)
    if ((await textOf(page, 'vorauszahlungen-naechster-termin')) !== 'Nächster Termin: 10.06.2026') fail(`The next due date should be 10.06.2026, reads „${await textOf(page, 'vorauszahlungen-naechster-termin')}“`)
    await page.locator(tid('vorauszahlungen-datum')).fill('14.11.2025')
    for (const i of [1, 2, 3, 4]) await page.locator(tid(`vorauszahlungen-betrag-${i}`)).fill(String(QUARTER_EUR))
    const saved = page.waitForResponse((r) => r.url().split('?')[0] === `${apiOrigin}${PREPAYMENTS}` && r.request().method() === 'PUT', { timeout: 15_000 })
    await page.locator(tid('vorauszahlungen-speichern')).click()
    const response = await saved.catch(() => fail('Saving the notice should reach the server'))
    if (!response.ok()) fail(`Saving the notice answered ${response.status()}: ${(await response.text()).slice(0, 200)}`)
    await visible(page, 'vorauszahlungen-termine', 'The proposal after saving')
    if ((await textOf(page, 'vorauszahlungen-rueckmeldung')) !== 'Gespeichert') fail(`Saving should be confirmed, reads „${await textOf(page, 'vorauszahlungen-rueckmeldung')}“`)

    // --- The server's proposal: a reduction, the paid date kept, the three open dates lowered ------------------
    const state = await call(api, 'GET', PREPAYMENTS)
    const { proposal } = state
    if (proposal.kind !== 'reduce') fail(`A halved profit should bring the reduction, the proposal is ${JSON.stringify(proposal)}`)
    if (proposal.fixedEur !== 4 * QUARTER_EUR) fail(`The fixed amount should be ${4 * QUARTER_EUR} €, is ${proposal.fixedEur}`)
    if (state.projectedFromMonths !== 3) fail(`The book of January to March should be projected, projectedFromMonths is ${state.projectedFromMonths}`)
    // § 37 Abs. 3 EStG with the whole range below: even the upper end lies 400 € under the notice.
    if (!(proposal.expectedTax.to <= proposal.fixedEur - 400)) fail(`The whole range should lie 400 € below the notice, it is ${JSON.stringify(proposal.expectedTax)}`)
    const [paid, ...open] = proposal.dates
    if (paid.open || paid.proposedEur !== QUARTER_EUR) fail(`10.3. is paid and keeps its amount, is ${JSON.stringify(paid)}`)
    if (open.length !== 3 || open.some((d) => !d.open || d.proposedEur >= QUARTER_EUR)) fail(`The three open dates should be lowered, they are ${JSON.stringify(open)}`)
    if (proposal.dates.reduce((sum, d) => sum + d.proposedEur, 0) !== proposal.targetEur) fail(`The dates should add up to the new amount ${proposal.targetEur} €`)

    // --- What the page shows: the amount of each open date, the projection and the letter -----------------------
    if (await page.locator(tid('vorauszahlungen-termin-2026-03-10')).count()) fail('The paid date 10.03.2026 should not be listed as open')
    for (const d of open) {
      const expected = `${dateDe(d.date)}: ${euro(d.proposedEur)} statt ${euro(QUARTER_EUR)}`
      const shown = await textOf(page, `vorauszahlungen-termin-${d.date}`)
      if (shown !== expected) fail(`The open date ${d.date} should read „${expected}“, reads „${shown}“`)
    }
    const card = await textOf(page, 'vorauszahlungen-vorschlag')
    if (!card.includes('Herabsetzung möglich')) fail(`The proposal should be headed „Herabsetzung möglich“, reads „${card.slice(0, 200)}“`)
    if (!card.includes('aus 3 Monaten aufs Jahr hochgerechnet')) fail(`The page should say the book is projected from 3 months, reads „${card.slice(0, 400)}“`)
    await visible(page, 'vorauszahlungen-schreiben', 'The application')
    await page.locator(tid('vorauszahlungen-schreiben-umschalten')).click()
    const letter = await textOf(page, 'vorauszahlungen-schreiben-text')
    for (const part of [
      'Antrag auf Herabsetzung der Einkommensteuer-Vorauszahlungen 2026 (§ 37 Abs. 3 EStG)',
      'Vorauszahlungsbescheid vom 14.11.2025',
      `von bisher ${euro(4 * QUARTER_EUR)} auf ${euro(proposal.targetEur)} herabzusetzen`,
      'hochgerechnet aus den Buchungen Januar bis März',
      '[Steuernummer]',
    ]) {
      if (!letter.includes(part)) fail(`The application should contain „${part}“, reads „${letter.slice(0, 600)}“`)
    }
    console.log(`[${TAG}] ✅ the reduction from ${proposal.fixedEur} € to ${proposal.targetEur} €: ${open.map((d) => `${dateDe(d.date)} ${d.proposedEur} €`).join(', ')}`)

    // --- The same in the book ----------------------------------------------------------------------------------
    await page.goto(`${webOrigin}/app/steuerjahr/${YEAR}/selbststaendig`, { waitUntil: 'networkidle' })
    await visible(page, 'business-link-est-vorauszahlungen', 'The book overview')
    await page.locator(tid('business-link-est-vorauszahlungen')).click()
    await visible(page, 'buch-vorauszahlungen', 'The prepayment page of the book')
    await visible(page, 'buch-vorauszahlungen-termine', 'The proposal on the prepayment page of the book')
    for (const d of open) {
      const shown = await textOf(page, `buch-vorauszahlungen-termin-${d.date}`)
      if (!shown.startsWith(`${dateDe(d.date)}: ${euro(d.proposedEur)}`)) fail(`The book should show ${dateDe(d.date)} with ${euro(d.proposedEur)}, reads „${shown}“`)
    }
    console.log(`[${TAG}] ✅ the book shows the same proposal`)

    await ctx.close()
    await api.dispose()
    console.log(`[${TAG}] PASS — a halved profit brings the reduction of the prepayments with the amount of each open date.`)
  } catch (error) {
    if (pageForSnapshot) await snapshotPage(pageForSnapshot, TAG)
    throw error
  } finally {
    await closeBrowser(browser)
    await stop()
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
