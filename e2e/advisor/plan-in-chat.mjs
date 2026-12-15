// Plan-in-chat gate (#451 slice 6, AC 11–14). The language model is stubbed inside the page: an
// init script answers the stream request with a ReadableStream this script feeds event by event
// (`window.__kiStub.push(event, data)`), so the checklist can be watched changing live and Stop can
// land in the middle of a plan. Everything else — sign-in, the session read, apply endpoints — is the
// real stack; the gate watches the real network for any write the plan might make on its own.
import { launchBrowser, closeBrowser, newContextAtBreakpoint, guardAgainst429 } from '../harness/browser.mjs'
import { startStack } from '../harness/stack.mjs'
import { fail, waitForBucketHeadroom } from '../harness/rate-limit.mjs'
import { skipSplash, signUpOutOfBand, submitLoginWithSecondFactor } from '../harness/flows.mjs'
import { verifyEmailSql } from '../harness/email-hash.mjs'

const AUTH_BUCKET = { windowMs: 10_000, max: 3, shared: true }
const TEST_PASSWORD = 'Sicheres-Passwort-1!'
const TAG = 'plan-in-chat'

/** Runs in the page before any app code: a controllable stand-in for the model's SSE stream. */
function installKiStub() {
  const realFetch = window.fetch.bind(window)
  const encoder = new TextEncoder()
  window.__kiStub = { bodies: [], controller: null, push: null }
  window.fetch = (input, init) => {
    const url = input instanceof Request ? input.url : String(input)
    if (!url.includes('/advisor/stream')) return realFetch(input, init)
    window.__kiStub.bodies.push(JSON.parse(init.body))
    const body = new ReadableStream({
      start(controller) {
        window.__kiStub.push = (event, data) => controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`))
        window.__kiStub.close = () => controller.close()
        init?.signal?.addEventListener('abort', () => controller.error(new DOMException('aborted', 'AbortError')))
      },
    })
    return Promise.resolve(new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } }))
  }
}

const push = (page, event, data) => page.evaluate(([e, d]) => window.__kiStub.push(e, d), [event, data])

async function stepText(page, n) {
  return page.locator(`[data-testid="advisor-plan-step-${n}"]`).innerText()
}

/** The step's status is a line icon (design audit #682); its accessibility label names it: „<text>: <status>“. */
async function waitForStep(page, n, status, label) {
  await page
    .waitForFunction(([i, st]) => document.querySelector(`[data-testid="advisor-plan-step-${i}"]`)?.getAttribute('aria-label')?.endsWith(`: ${st}`), [n, status], { timeout: 5_000 })
    .catch(async () => fail(`${label}: step ${n} should be ${status}, shows "${await stepText(page, n).catch(() => '(missing)')}"`))
}

async function main() {
  const { apiOrigin, webOrigin, sql, stop } = await startStack()
  const browser = await launchBrowser()
  try {
    const email = `plan-in-chat-e2e-${Date.now()}@beispiel.de`
    await waitForBucketHeadroom(AUTH_BUCKET, 'sign-up/email', TAG)
    await signUpOutOfBand(apiOrigin, webOrigin, email, TEST_PASSWORD)
    sql(verifyEmailSql(email))

    const ctx = await newContextAtBreakpoint(browser, 'l')
    await ctx.addInitScript(installKiStub)
    const page = await ctx.newPage()
    guardAgainst429(page, fail, '/api/auth/')

    // Every write the stack could see: a plan must never cause one by itself (AC 13).
    const writes = []
    page.on('request', (req) => {
      const method = req.method()
      if (method === 'GET' || method === 'OPTIONS' || req.url().includes('/advisor/stream') || req.url().includes('/api/auth/')) return
      writes.push(`${method} ${new URL(req.url()).pathname}`)
    })

    await skipSplash(page, webOrigin)
    await waitForBucketHeadroom(AUTH_BUCKET, 'sign-in/email', TAG)
    await submitLoginWithSecondFactor(page, email, TEST_PASSWORD, TAG)
    await page.waitForURL((u) => u.pathname === '/app', { timeout: 15_000 })
    await page.getByRole('tab', { name: 'Eule' }).click()
    await page.locator('[data-testid="advisor-chat-panel"]').waitFor({ state: 'visible', timeout: 15_000 })
    // On an empty return the opening replaces the initial shortcuts with the interview.
    // Wait for that settled state, then expand the shortcuts just as the user does.
    await page.locator('[data-testid="advisor-opening-start"]').waitFor({ state: 'visible', timeout: 15_000 })
    await page.locator('[data-testid="advisor-chips-more"]').click()
    const writesBefore = writes.length

    // Row A — the quick start sends forgotten_check and the checklist changes live (AC 11, AC 12).
    await page.locator('[data-testid="advisor-chip-vergessen"]').click()
    await page.waitForFunction(() => window.__kiStub.push !== null, null, { timeout: 5_000 })
    const sent = await page.evaluate(() => window.__kiStub.bodies.at(-1))
    if (sent.quickAction !== 'forgotten_check') fail(`Row A: the chip must send quickAction=forgotten_check, sent ${JSON.stringify(sent)}`)

    await push(page, 'status', { text: 'Eule prüft deine Akte & Paragraphen …' })
    await push(page, 'plan', { steps: [{ text: 'Arbeitsweg prüfen', status: 'laeuft' }, { text: 'Spenden prüfen', status: 'offen' }] })
    await waitForStep(page, 1, 'läuft', 'Row A')
    await waitForStep(page, 2, 'offen', 'Row A')
    await push(page, 'plan', { steps: [{ text: 'Arbeitsweg prüfen', status: 'erledigt' }, { text: 'Spenden prüfen', status: 'laeuft' }] })
    await waitForStep(page, 1, 'erledigt', 'Row A')
    await waitForStep(page, 2, 'läuft', 'Row A')
    console.log(`[${TAG}] ✅ Row A — the chip sends forgotten_check; offen → läuft → erledigt change live`)

    // Row B — after the answer the checklist collapses to „2 Schritte erledigt“ (a chevron, aria-expanded=false) and expands (AC 11).
    await push(page, 'plan', { steps: [{ text: 'Arbeitsweg prüfen', status: 'erledigt' }, { text: 'Spenden prüfen', status: 'erledigt' }] })
    await push(page, 'token', { text: 'Bei den Spenden fehlt noch eine Bescheinigung.' })
    await page.locator('[data-testid="advisor-streaming-message"]').waitFor({ state: 'visible', timeout: 5_000 })
    const now = new Date().toISOString()
    await page.route('**/advisor/session', async (route) => {
      // The page may close while this read is in flight; a late answer is irrelevant then.
      const res = await route.fetch().catch(() => null)
      if (res === null) return
      const json = await res.json()
      json.messages = [
        { id: 'stub-u1', role: 'user', content: 'Was hab ich vergessen?', meta: null, createdAt: now },
        { id: 'stub-a1', role: 'assistant', content: 'Bei den Spenden fehlt noch eine Bescheinigung.', meta: null, createdAt: now },
      ]
      await route.fulfill({ response: res, json })
    })
    await push(page, 'done', { mode: 'langgraph', userMessage: null, assistantMessage: null })
    await page.evaluate(() => window.__kiStub.close())
    // The finished plan is first drawn in the running turn and then moves above the stored answer, as a new
    // element. A click that falls into that move is lost (2026-12-10, PR 694: „step 2 … shows (missing)“), so the
    // row waits until the turn has ended and the stored answer stands before it reads and presses the toggle.
    await page.locator('[data-testid="advisor-streaming-message"]').waitFor({ state: 'detached', timeout: 10_000 }).catch(() => fail('Row B: the running turn should end once the stream is closed'))
    await page.locator('[data-testid="advisor-assistant-message"]').last().waitFor({ state: 'visible', timeout: 10_000 }).catch(() => fail('Row B: the stored answer should stand after the turn'))
    const toggle = page.locator('[data-testid="advisor-plan-toggle"]')
    await toggle.waitFor({ state: 'visible', timeout: 10_000 })
    const summary = await toggle.innerText()
    if (!summary.includes('2 Schritte erledigt')) fail(`Row B: expected „2 Schritte erledigt“, got "${summary}"`)
    if ((await toggle.getAttribute('aria-expanded')) !== 'false') fail('Row B: the collapsed summary should say it is folded (aria-expanded=false)')
    if ((await page.locator('[data-testid="advisor-plan-step-1"]').count()) !== 0) fail('Row B: a finished plan starts collapsed')
    await toggle.click()
    await waitForStep(page, 2, 'erledigt', 'Row B')
    console.log(`[${TAG}] ✅ Row B — finished plan collapses to „2 Schritte erledigt“ above the answer and expands`)

    // Row C — Stop in the middle of a plan: finished steps stay, the running one is aborted (AC 14).
    // The session stub stays: removing it while the post-answer re-read is in flight can leave that
    // read hanging, and the chat would then stay "answering". Wait until it is idle instead.
    await page.locator('[data-testid="advisor-chat-send"]').waitFor({ state: 'visible', timeout: 10_000 })
    const input = page.locator('[data-testid="advisor-chat-input"]')
    await input.fill('Prüf bitte Arbeitsweg und Riester')
    await input.press('Enter')
    await page.waitForFunction(() => window.__kiStub.bodies.length === 2, null, { timeout: 10_000 })
    await push(page, 'plan', { steps: [{ text: 'Arbeitsweg prüfen', status: 'erledigt' }, { text: 'Riester prüfen', status: 'laeuft' }] })
    await waitForStep(page, 2, 'läuft', 'Row C')
    await page.locator('[data-testid="advisor-chat-stop"]').click()
    await page.locator('[data-testid="advisor-message-aborted"]').waitFor({ state: 'visible', timeout: 5_000 })
    await waitForStep(page, 1, 'erledigt', 'Row C')
    await waitForStep(page, 2, 'abgebrochen', 'Row C')
    console.log(`[${TAG}] ✅ Row C — Stop mid-plan keeps the done steps and marks the running one „abgebrochen“`)

    // Row D — nothing above wrote to the file (AC 13).
    const planWrites = writes.slice(writesBefore)
    if (planWrites.length > 0) fail(`Row D: the plan must not write without a click, saw ${planWrites.join(', ')}`)
    console.log(`[${TAG}] ✅ Row D — no write request while the plan ran`)

    await page.unrouteAll({ behavior: 'ignoreErrors' })
    await ctx.close()
    console.log(`[${TAG}] PASS — live plan, collapse, Stop mid-plan and zero-write verified.`)
  } finally {
    await closeBrowser(browser)
    await stop()
  }
}

main().catch((error) => {
  console.error(`[${TAG}] FAIL —`, error?.message ?? error)
  process.exit(1)
})
