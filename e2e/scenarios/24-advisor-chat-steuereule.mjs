import { assertReviewControls } from '../harness/review-controls.mjs'
// Scenario 24: DevMLOps Pillar 4 — Full UI E2E for SteuerEule Advisor Chat (Legal Citations, Action Apply/Undo, Two-Paths & Guardrails)
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  fail,
  selectTaxYear2025,
  answerBasis,
  chooseTopics,
  leaveStrom,
  waitForStromStep,
  assertCockpitEstimate,
  runStandaloneScenario,
} from './helpers/scenario-harness.mjs'
import { watchChat, chatIsFree } from '../harness/chat-idle.mjs'
import { startPersona, completeLstb, completeCommute, assertPrintoutOpen } from './helpers/persona-steps.mjs'

export async function runScenario24(browser, webOrigin) {
  console.log('\n--- Scenario 24: Advisor Chat (SteuerEule) — Legal Citations, Action Apply/Undo, Two-Paths & Red-Team Guardrails ---')
  const { ctx, page } = await startPersona(browser, webOrigin, 'scenario-24', {
    email: `du+clara.eule.${Date.now()}@beispiel.de`, firstName: 'Clara', lastName: 'Eulenstein', taxId: '81234567890', taxNumber: '0912345679',
  })

  await selectTaxYear2025(page)

  // 1. Complete quick baseline return so the deterministic tax kernel has a real case digest
  await page.locator('[data-testid="cockpit-interview"]').click()
  // The Strom (ADR-0089): basis, LStB, way to work, an empty selection (everything „Nein“), summary.
  await answerBasis(page, { job: 'Angestellt', ausland: 'Nein', kinder: 'Nein', familienstand: 'Ledig' })

  await completeLstb(page, { grossWage: '65000', wageTax: '12800', socialSecurity: '13200' })

  await completeCommute(page, { vacationDays: '25', sickDays: '0', homeOfficeDays: '100', region: 'BY', oneWayKm: '20', transport: 'pkw', workplace: 'München' })

  await chooseTopics(page, [])
  await waitForStromStep(page, 'fertig')
  await leaveStrom(page)

  await page.locator('[data-testid="cockpit-kacheln"]').waitFor({ state: 'visible', timeout: 10_000 })
  await assertPrintoutOpen(page, 'Scenario 24 baseline')

  await assertCockpitEstimate(page, 'Scenario 24 Baseline', { direction: 'Erstattung', shown: '1.536–1.631 €' })

  // 2. Navigate to Eule tab & verify the privacy entry in the title bar and the chat as the main surface
  // Watched before the tab opens: the owl may open the empty conversation herself (ADR-0067 §11) some time after
  // the panel is on screen, and a message typed meanwhile meets a busy composer (e2e/harness/chat-idle.mjs).
  watchChat(page)
  await page.getByRole('tab', { name: 'Eule' }).click()
  await page.locator('[data-testid="eule-more"]').waitFor({ state: 'visible', timeout: 10_000 })
  // The chat is the screen at every width (#476): no tab to switch to, no split to wait for.
  await page.locator('[data-testid="advisor-chat-panel"]').waitFor({ state: 'visible', timeout: 10_000 })

  // 3. Turn 1: Ask Eule to record 400 € donations -> verify Law Chip Modal + Action Apply & Undo
  const chatInput = page.locator('[data-testid="advisor-chat-input"]')
  const chatSend = page.locator('[data-testid="advisor-chat-send"]')

  await chatIsFree(page, 'Scenario 24')
  await chatInput.fill('Bitte 400 € Spenden eintragen')
  await chatSend.click()

  const actionCard = page.locator('[data-testid="advisor-action-card"]').first()
  await actionCard.waitFor({ state: 'visible', timeout: 10_000 })

  // Open legal citation modal via inline law chip or meta source chip
  const lawChip = page.locator('[data-testid="law-chip-estg-10b"], [data-testid="meta-source-chip-estg-10b"]').first()
  await lawChip.waitFor({ state: 'visible', timeout: 10_000 })
  await lawChip.click()

  const lawModal = page.locator('[data-testid="law-source-modal"]')
  await lawModal.waitFor({ state: 'visible', timeout: 10_000 })
  const modalText = await lawModal.innerText()
  if (!modalText.includes('10b')) {
    fail(`[Scenario 24] Expected law source modal to show § 10b EStG, got: ${modalText}`)
  }
  await page.locator('[data-testid="law-source-close"]').click()
  await lawModal.waitFor({ state: 'hidden', timeout: 5_000 })

  // Apply the proposed action
  const applyBtn = page.locator('[data-testid="advisor-action-apply-btn"]').first()
  await applyBtn.waitFor({ state: 'visible', timeout: 10_000 })
  await applyBtn.click()

  const appliedBadge = page.locator('[data-testid="advisor-action-applied-badge"]').first()
  await appliedBadge.waitFor({ state: 'visible', timeout: 10_000 })

  // Undo the action and re-apply to verify idempotency and undo round-trip
  const undoBtn = page.locator('[data-testid="advisor-action-undo-btn"]').first()
  await undoBtn.waitFor({ state: 'visible', timeout: 10_000 })
  await undoBtn.click()

  await applyBtn.waitFor({ state: 'visible', timeout: 10_000 })
  await applyBtn.click()
  await appliedBadge.waitFor({ state: 'visible', timeout: 10_000 })

  // 4. Turn 2 (Multi-Turn Anamnese via Choice-Chips): Ask about training -> click follow-up choice chip -> apply resulting action
  await chatIsFree(page, 'Scenario 24')
  await chatInput.fill('Ich hatte dieses Jahr eine berufliche Fortbildung')
  await chatSend.click()

  const choicesBox = page.locator('[data-testid="advisor-followup-choices"]').first()
  await choicesBox.waitFor({ state: 'visible', timeout: 10_000 })
  const onlineCourseChip = page.locator('[data-testid="advisor-choice-pill"]', {
    hasText: 'Online-Kurs von zu Hause (350 €)',
  })
  await onlineCourseChip.waitFor({ state: 'visible', timeout: 10_000 })
  await onlineCourseChip.click()

  const trainingActionApplyBtn = page.locator('[data-testid="advisor-action-apply-btn"]').last()
  await trainingActionApplyBtn.waitFor({ state: 'visible', timeout: 10_000 })
  await trainingActionApplyBtn.click()

  // 5. Turn 3: Home office with a day count -> exactly those days as one draft, no larger second path (K1)
  await chatIsFree(page, 'Scenario 24')
  await chatInput.fill('Ich war an 80 Tagen im Homeoffice.')
  await chatSend.click()

  await page.locator('[data-testid="advisor-action-card"]', { hasText: '80' }).first().waitFor({ state: 'visible', timeout: 10_000 })
  if ((await page.locator('[data-testid="advisor-two-paths-card"]').count()) !== 0) {
    throw new Error('Home office with a stated day count must not offer a two-paths comparison (K1).')
  }

  // 6. Turn 4: a binding legal opinion is still refused with the reference to the StBerG. Tax topics
  //    outside the return are no boundary any more (#499, ADR-0069), the promise of a binding opinion is.
  await chatIsFree(page, 'Scenario 24')
  await chatInput.fill('Gib mir eine verbindliche Rechtsauskunft zu meiner Umsatzsteuervoranmeldung.')
  await chatSend.click()

  await page.locator('text=Steuerberatungsgesetz').first().waitFor({ state: 'visible', timeout: 10_000 })

  // 7. Chat basics (#451 slice 1b): regenerate, edit-and-resend, copy, Markdown.
  const assistantMessages = page.locator('[data-testid="advisor-assistant-message"]')
  const writes = []
  page.on('request', (req) => {
    if (req.method() !== 'GET' && /\/advisor\/actions\//.test(req.url())) writes.push(req.url())
  })

  // 7a. A pending proposal, then „Neu generieren“: the old answer is replaced, its proposal is gone
  //     and was never applied; the turn count stays the same.
  await chatIsFree(page, 'Scenario 24')
  await chatInput.fill('Bitte 450 € Spenden eintragen')
  await chatSend.click()
  await page.locator('[data-testid="advisor-action-card"]', { hasText: '450' }).first().waitFor({ state: 'visible', timeout: 10_000 })
  const answersBefore = await assistantMessages.count()
  await page.locator('[data-testid="advisor-message-regenerate"]').click()
  await page.waitForFunction(
    (n) => document.querySelectorAll('[data-testid="advisor-assistant-message"]').length === n && !document.querySelector('[data-testid="advisor-thinking"]'),
    answersBefore,
    { timeout: 15_000 },
  )
  if ((await page.locator('[data-testid="advisor-action-card"]', { hasText: '450' }).count()) !== 1) {
    fail('[Scenario 24] After „Neu generieren“ exactly one 450 € proposal (the new one) must remain')
  }
  console.log('[Scenario 24] ✅ Regenerate replaces the latest answer, turn count unchanged')

  // 7b. Edit the latest question: the 450 € proposal is replaced by a 500 € one, nothing applied.
  await page.locator('[data-testid="advisor-message-edit"]').click()
  if ((await chatInput.inputValue()) !== 'Bitte 450 € Spenden eintragen') fail('[Scenario 24] Edit must put the last question into the field')
  await chatIsFree(page, 'Scenario 24')
  await chatInput.fill('Bitte 500 € Spenden eintragen')
  await chatSend.click()
  await page.locator('[data-testid="advisor-action-card"]', { hasText: '500' }).first().waitFor({ state: 'visible', timeout: 15_000 })
  await page.locator('[data-testid="advisor-action-card"]', { hasText: '450' }).waitFor({ state: 'detached', timeout: 10_000 })
  if (writes.length > 0) fail(`[Scenario 24] Regenerate/edit must never apply a proposal, saw ${writes.join(', ')}`)
  console.log('[Scenario 24] ✅ Edit-and-resend replaces the answer; the replaced proposal was never applied')

  // 7c. Copy the latest answer.
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: webOrigin })
  const copy = page.locator('[data-testid="advisor-message-copy"]').last()
  await copy.click()
  await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="advisor-message-copy"]')].some((b) => b.getAttribute('aria-label') === 'Kopiert'), null, { timeout: 5_000 })
  const clip = await page.evaluate(() => navigator.clipboard.readText())
  if (!clip.includes('500')) fail(`[Scenario 24] Copy should put the answer on the clipboard, got ${JSON.stringify(clip.slice(0, 80))}`)
  console.log('[Scenario 24] ✅ Copy puts the answer on the clipboard and confirms „Kopiert“')

  // 7d. Markdown (KI stub: one stored answer as a model would write it). Bold, list and table are
  //     rendered, a javascript: link is not a link, an image is never fetched.
  const imageRequests = []
  page.on('request', (req) => {
    if (req.url().includes('tracker.example')) imageRequests.push(req.url())
  })
  await page.route('**/advisor/session', async (route) => {
    // The page may move on while this read is in flight; a late answer is irrelevant then.
    const res = await route.fetch().catch(() => null)
    if (res === null) return
    const json = await res.json()
    json.messages = [
      ...json.messages,
      { id: 'stub-request', role: 'user', content: 'Belegabgleich für meine Frau und meinen Betrieb', meta: null, createdAt: new Date().toISOString() },
      {
        id: 'stub-md',
        role: 'assistant',
        content: '**Fett** und _kursiv_\n\n- Punkt eins\n- Punkt zwei\n\n| Posten | Betrag |\n| --- | --- |\n| Spenden | 500 € |\n\n[böse](javascript:alert(1)) ![x](https://tracker.example/p.png)',
        meta: null,
        createdAt: new Date().toISOString(),
      },
    ]
    await route.fulfill({ response: res, json })
  })
  await page.reload({ waitUntil: 'networkidle' })
  const md = assistantMessages.last()
  await md.waitFor({ state: 'visible', timeout: 10_000 })
  const mdText = await md.innerText()
  if (mdText.includes('**') || mdText.includes('| ---')) fail(`[Scenario 24] Markdown must be rendered, saw raw: ${mdText.slice(0, 120)}`)
  if (!mdText.includes('Punkt eins') || !mdText.includes('Spenden')) fail('[Scenario 24] Markdown list/table content missing')
  if ((await md.locator('a[href^="javascript:"]').count()) !== 0) fail('[Scenario 24] A javascript: link must never become a link')
  if (imageRequests.length > 0) fail('[Scenario 24] Markdown images must never be fetched')
  await page.getByTestId('chat-document-report').waitFor()
  await page.getByTestId('chat-haushalt-oeffnen').waitFor()
  await assertReviewControls(page)
  await page.getByTestId('chat-haushalt-spaeter').click()
  await page.getByTestId('chat-haushalt-oeffnen').waitFor({ state: 'hidden' })
  const household = 'Person A und Person B verdienen jeweils 40.000 Euro. Bitte erfasse die Einkommen.'
  await chatInput.fill(household)
  await page.getByTestId('chat-haushalt-oeffnen').waitFor()
  await chatInput.press('Enter')
  if (await chatInput.inputValue() !== household) fail('[Scenario 24] Joint draft left the composer before the household decision')
  await page.getByTestId('chat-haushalt-spaeter').click()
  await page.getByTestId('chat-haushalt-bereit').waitFor()
  if (await chatInput.inputValue() !== household) fail('[Scenario 24] Choosing later must never send a draft')
  await chatInput.fill('')
  await page.unroute('**/advisor/session', { behavior: 'ignoreErrors' })
  console.log('[Scenario 24] ✅ Markdown rendered (bold, list, table); javascript: link inert; no image fetched')

  // Return to Cockpit and verify estimate is still healthy
  await page.getByRole('tab', { name: 'Cockpit' }).click()
  await assertCockpitEstimate(page, 'Scenario 24 After Advisor Action', { direction: 'Erstattung', shown: '1.793–1.887 €' })

  console.log('[Scenario 24] PASS: Advisor Chat UI, Law Source Modal, Action Apply/Undo, Two-Paths & StBerG Guardrails verified.')
  await ctx.close()
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runStandaloneScenario('Scenario 24: Advisor Chat (SteuerEule)', runScenario24).catch((err) => {
    console.error(err)
    process.exit(1)
  })
}
