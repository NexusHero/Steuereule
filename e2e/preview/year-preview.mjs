// ADR-0129 — the preview of the running tax year, end to end in the real app and against the real API:
// an account that has only last year's case gets an estimate of the running year with last year's values
// standing in, the cockpit of the running year points at it, the page names what stood in and what still
// lowers the tax before the year ends, and nothing is written into the running year. The honest states
// (no estimate, a failed load) are served here as route mocks with the API's response shape.
//
// The running year is the server's (GET /v1/capabilities), so the row does not depend on the day it runs.
//
// Run against a running stack in ATTACH mode (API_ORIGIN, WEB_ORIGIN, DATABASE_URL set).
import { launchBrowser, closeBrowser, newContextAtBreakpoint, guardAgainst429 } from '../harness/browser.mjs'
import { startStack } from '../harness/stack.mjs'
import { fail } from '../harness/rate-limit.mjs'
import { createAccount, answer, browserLogin, call, putLstb } from '../harness/api-account.mjs'

const TAG = 'vorschau'
const json = (body, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) })

async function main() {
  const { apiOrigin, webOrigin, sql, stop } = await startStack()
  const browser = await launchBrowser()
  try {
    const user = await createAccount({ apiOrigin, webOrigin, sql, tag: TAG })
    const api = user.api
    const running = (await call(api, 'GET', '/v1/capabilities')).runningTaxYear
    if (!Number.isInteger(running)) fail(`GET /v1/capabilities should name the running tax year, got ${running}`)
    const previous = running - 1
    const route = `**/v1/steuerjahre/${running}/vorschau`

    // --- API: only last year has a case --------------------------------------------------------------
    await answer(api, previous, [['job', 'Angestellt'], ['ausland', 'Nein'], ['kinder', 'Nein'], ['familienstand', 'Ledig']])
    await putLstb(api, previous, 48000, 7100, 9850)
    const preview = await call(api, 'GET', `/v1/steuerjahre/${running}/vorschau`)
    if (preview.taxYear !== running || preview.basedOnYear !== previous || preview.deadline !== `${running}-12-31`) fail(`the preview should be of ${running} on ${previous}: ${JSON.stringify(preview).slice(0, 200)}`)
    if (preview.estimate.kind !== 'spanne') fail(`last year's case should give an estimate, got ${JSON.stringify(preview.estimate)}`)
    for (const part of ['wageTaxCertificate', 'interviewRows']) if (!preview.standIns.includes(part)) fail(`${part} should stand in from ${previous}: ${JSON.stringify(preview.standIns)}`)
    if (!preview.levers.some((lever) => lever.id === 'spende')) fail(`the preview should price a donation: ${JSON.stringify(preview.levers)}`)
    const notRunning = await api.fetch(`/v1/steuerjahre/${previous}/vorschau`)
    if (notRunning.status() !== 422) fail(`a preview of ${previous} should answer 422, answered ${notRunning.status()}`)
    // Nothing was written into the running year: its own estimate is still open.
    const own = await call(api, 'GET', `/v1/steuerjahre/${running}/steuerschaetzung`)
    if (own.kind === 'spanne') fail(`the running year should have no estimate of its own, the preview must not write into it`)
    console.log(`[${TAG}] ✅ API — ${running} previewed on ${previous}, nothing written, ${previous} refused`)

    // --- Phone: the cockpit of the running year points at the preview -----------------------------------
    const ctx = await newContextAtBreakpoint(browser, 's')
    const page = await ctx.newPage()
    guardAgainst429(page, fail, '/api/auth/')
    await browserLogin(page, webOrigin, user.email, TAG)
    const byId = (id) => page.locator(`[data-testid="${id}"]`)
    const see = async (id, timeout = 15_000) => byId(id).waitFor({ state: 'visible', timeout }).catch(() => fail(`${id} should be visible`))
    const gone = async (id) => { if ((await byId(id).count()) > 0) fail(`${id} should not be there`) }
    const textOf = async (id) => (await byId(id).innerText()).replace(/ /g, ' ')

    // A second notice (a proposal to lower the prepayments) comes first; the preview then waits behind „Weitere Hinweise“.
    const prepaymentsPath = `/v1/steuerjahre/${running}/vorauszahlungen`
    const prepayments = await call(api, 'GET', prepaymentsPath)
    await page.route(`**${prepaymentsPath}`, (r) => r.fulfill(json({ ...prepayments, proposal: { ...prepayments.proposal, kind: 'reduce', differenceEur: -1200 } })))
    await page.getByTestId('cockpit-year').click()
    await byId(`jahr-${running}`).click()
    await see('vorauszahlungen-hinweis')
    await see('cockpit-weitere-hinweise')
    await gone('vorschau-hinweis')
    await byId('cockpit-weitere-hinweise').click()
    await see('vorschau-hinweis')
    if (!(await textOf('vorschau-hinweis')).includes(`Vorschau ${running} mit Werten aus ${previous}`)) fail('the cockpit hint should say the figure rests on last year')
    await byId('vorschau-hinweis-oeffnen').click()
    await page.waitForURL((u) => u.pathname === `/app/steuerjahr/${running}/vorschau`, { timeout: 15_000 }).catch(() => fail('the hint should open the preview page'))

    for (const id of ['vorschau-schaetzung', 'vorschau-betrag', 'vorschau-grundlage', 'vorschau-vorjahr-wageTaxCertificate', 'vorschau-vorjahr-interviewRows', 'vorschau-hebel', 'vorschau-hebel-spende']) await see(id)
    if (!(await textOf('vorschau-schaetzung')).includes('Das ist eine Schätzung als Spanne, kein Bescheid.')) fail('the figure should be labelled as an estimate')
    if (!(await textOf('vorschau-grundlage')).includes(`Davon wird nichts in ${running} gespeichert.`)) fail('the page should say nothing is saved into the running year')
    if (!(await textOf('vorschau-hebel')).includes(`Bis 31. Dezember ${running} noch möglich`)) fail('the levers should name the last day of the year')
    console.log(`[${TAG}] ✅ Phone — cockpit hint, estimate, what stood in from ${previous}, levers until 31.12.`)

    // --- Honest states ---------------------------------------------------------------------------------
    await page.route(route, (r) => r.fulfill(json({ ...preview, standIns: [], estimate: { kind: 'offen', missing: ['bruttoarbeitslohn', 'lohnsteuer'] }, levers: [] })))
    await page.goto(`${webOrigin}/app/steuerjahr/${running}/vorschau`, { waitUntil: 'networkidle' })
    await see('vorschau-ohne-schaetzung')
    if (!(await textOf('vorschau-ohne-schaetzung')).includes('fehlen noch 2 Angaben')) fail('an open preview should say how much is missing')
    await gone('vorschau-betrag')
    await gone('vorschau-hebel')
    await page.unroute(route)
    await page.route(route, (r) => r.fulfill(json({ message: 'e2e' }, 500)))
    await page.goto(`${webOrigin}/app/steuerjahr/${running}/vorschau`, { waitUntil: 'networkidle' })
    await see('vorschau-fehler')
    await gone('vorschau-betrag')
    await page.unroute(route)
    console.log(`[${TAG}] ✅ Honest states — no estimate says what is missing, a failed load shows no figure`)

    // --- Desktop: the same page at the wide breakpoint ----------------------------------------------------
    const wideCtx = await newContextAtBreakpoint(browser, 'l')
    const wide = await wideCtx.newPage()
    guardAgainst429(wide, fail, '/api/auth/')
    await browserLogin(wide, webOrigin, user.email, TAG)
    await wide.goto(`${webOrigin}/app/steuerjahr/${running}/vorschau`, { waitUntil: 'networkidle' })
    for (const id of ['vorschau-betrag', 'vorschau-grundlage', 'vorschau-hebel']) {
      await wide.locator(`[data-testid="${id}"]`).waitFor({ state: 'visible', timeout: 15_000 }).catch(() => fail(`${id} should be visible at the wide breakpoint`))
    }
    console.log(`[${TAG}] ✅ Desktop — the preview at the wide breakpoint`)

    await wideCtx.close()
    await ctx.close()
    await api.dispose()
    console.log(`[${TAG}] PASS — the preview of the running year, its cockpit hint and its honest states verified (ADR-0129).`)
  } finally {
    await closeBrowser(browser)
    await stop()
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
