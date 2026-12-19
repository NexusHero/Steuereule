// Scenario 23: Deep Dialog Matrix — Guest-to-Account Upgrade (rememberedPendingPath) & Multi-Tax-Year Isolation
// Tests starting as a Guest -> Strom basis page -> Konto-Wand -> Registering directly from Konto-Wand -> Onboarding ->
// Automatic resumption of the exact funnel path ('ch'), plus switching between 2025 and 2026 on Cockpit.
import path from 'node:path'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import {
  AUTH_BUCKET,
  TEST_PASSWORD,
  newContextAtBreakpoint,
  guardAgainst429,
  fail,
  waitForBucketHeadroom,
  skipSplash,
  selectTaxYear,
  openTile,
  answerBasis,
  chooseTopics,
  fillTopic,
  leaveStrom,
  waitForStromStep,
  runStandaloneScenario,
  verifyAndSignInAccount,
  awaitWrite,
  saveMasterData,
} from './helpers/scenario-harness.mjs'

export async function runScenario23(browser, webOrigin) {
  console.log('\n--- Scenario 23: Dialog Matrix — Guest-to-Account Upgrade & Multi-Tax-Year Isolation ---')
  const ctx = await newContextAtBreakpoint(browser, 'l')
  const page = await ctx.newPage()
  guardAgainst429(page, fail)

  await waitForBucketHeadroom(AUTH_BUCKET, 'auth', 'scenario-23')
  await skipSplash(page, webOrigin)

  // 1. Start as Guest on LoginScreen
  const guestBtn = page.locator('[data-testid="login-guest-link"]')
  await guestBtn.waitFor({ state: 'visible', timeout: 10_000 })
  await guestBtn.click()

  // 2. Answer the Strom's basis page (ADR-0089) as Guest choosing Swiss Cross-Border path ('ch')
  await answerBasis(page, { job: 'Angestellt', ausland: 'Ja, in die Schweiz', kinder: 'Nein', familienstand: 'Ledig' })

  // 3. Arrives on Konto-Wand showing "Grenzgänger CH" path -> Click "Konto anlegen und weitermachen"
  // The wall names the path in its heading. The cockpit underneath names it too („Mit Konto weitermachen · …“)
  // once the guest session has loaded, so the heading is addressed, not any text on the page.
  await page.getByRole('heading', { name: /Grenzgänger CH/ }).waitFor({ state: 'visible', timeout: 10_000 })
  const downloaded = page.waitForEvent('download')
  await page.getByText('Plan speichern', { exact: true }).click()
  const plan = await readFile(await (await downloaded).path(), 'utf8')
  if (!/Dein Plan für 20\d\d/.test(plan) || !plan.includes('☐') || !plan.includes('Lohnausweis')) fail('Missing Swiss guest checklist')
  const registerFromWallBtn = page.locator('text=Konto anlegen und weitermachen')
  await registerFromWallBtn.waitFor({ state: 'visible', timeout: 10_000 })
  await registerFromWallBtn.click()

  // 4. Complete Registration & Onboarding
  const email = `du+matrix.gastupgrade.${Date.now()}@beispiel.de`
  await page.locator('[data-testid="registrierung-email"]').waitFor({ state: 'visible', timeout: 10_000 })
  await page.locator('[data-testid="registrierung-email"]').fill(email)
  await page.getByText('Passwort + Authenticator-App', { exact: true }).click()
  await page.locator('[data-testid="registrierung-passwort"]').fill(TEST_PASSWORD)
  const signUpRequest = page.waitForRequest((request) => request.url().endsWith('/api/auth/sign-up/email'), { timeout: 10_000 })
  await page.locator('[data-testid="registrierung-submit"]').click()
  const apiOrigin = new URL((await signUpRequest).url()).origin

  const continueButton = page.locator('[data-testid="registrierung-success-weiter"]')
  await continueButton.waitFor({ state: 'visible', timeout: 10_000 })
  await continueButton.click()

  await page.locator('[data-testid="onboarding-vorname"]').waitFor({ state: 'visible', timeout: 10_000 })
  await page.locator('[data-testid="onboarding-vorname"]').fill('Lukas')
  await page.locator('[data-testid="onboarding-nachname"]').fill('Gastupgrade')
  await page.locator('[data-testid="onboarding-weiter"]').click()

  const taxIdField = page.locator('[data-testid="onboarding-steuerid"]')
  const taxIdHint = page.locator('[data-testid="onboarding-steuerid-hinweis"]')
  await taxIdField.waitFor({ state: 'visible', timeout: 10_000 })
  // #67: eleven digits that cannot be a Steuer-ID (a leading 0) get the hint, a number with a correct check
  // digit gets none, and the hint never stops the step: the scenario goes on with the first number.
  await taxIdField.fill('04452397686')
  await taxIdHint.waitFor({ state: 'visible', timeout: 10_000 })
  await taxIdField.fill('86095742719')
  await taxIdHint.waitFor({ state: 'detached', timeout: 10_000 })
  await taxIdField.fill('04452397686')
  await taxIdHint.waitFor({ state: 'visible', timeout: 10_000 })
  await page.locator('[data-testid="onboarding-weiter"]').click()
  await page.locator('[data-testid="onboarding-weiter"]').click()

  const saveButton = page.locator('[data-testid="onboarding-speichern"]')
  await saveButton.waitFor({ state: 'visible', timeout: 10_000 })
  await saveButton.click()

  await saveButton.waitFor({ state: 'detached', timeout: 10_000 })

  // Sign-up returns no session (ADR-0109): the onboarding above ran as the guest, and the path behind the
  // Konto-Wand stays closed until the address is verified and the account signs in. That first verified
  // sign-in, with the guest cookie still in this browser, moves the guest's answers and profile to the
  // account (ADR-0012); the reload lets the app see the session.
  await verifyAndSignInAccount(page, { email, password: TEST_PASSWORD, apiOrigin, webOrigin, callerLabel: 'scenario-23' })
  await page.reload({ waitUntil: 'networkidle' })

  // 5. Verify rememberedPendingPath ('ch') automatically opens CrossBorderScreen once the account is signed in.
  await page.locator('[data-testid="ch-wohnsitz-deutschland"]').waitFor({ state: 'visible', timeout: 15_000 })
  console.log('[Scenario 23] Verified: Guest-to-Account upgrade automatically resumed CrossBorderScreen (rememberedPendingPath).')

  // Return to Cockpit by closing the Sheet (TabBar is hidden while Sheet is open)
  await page.locator('[data-testid="sheet-schliessen"]').click()
  await page.locator('[data-testid="sheet-schliessen"]').waitFor({ state: 'detached', timeout: 10_000 })
  await page.locator('[data-testid="cockpit-erstattung"]').waitFor({ state: 'visible', timeout: 10_000 })

  // 6. Multi-Tax-Year Isolation (the guest starts on the last completed year since UX review K2): 2025 (migrated from Guest with CH path) vs 2026 (fresh year)
  await selectTaxYear(page, 2025)
  await page.locator('[data-testid="cockpit-weiter"]').waitFor({ state: 'visible', timeout: 10_000 })
  // A donation in 2025 through the catalogue behind its tile: 2026 offers it as last year's amount.
  await openTile(page, 'sonderausgaben')
  await page.locator('[data-testid="katalog-option-spenden-Ja"]').click()
  await page.locator('[data-testid="katalog-input-spenden-betrag"]').fill('300')
  await page.locator('[data-testid="katalog-submit-spenden-betrag"]').click()
  await page.locator('[data-testid="katalog-option-kv-pv-Nein"]').click()
  await page.locator('[data-testid="katalog-option-riester-Nein"]').click()
  await page.locator('[data-testid="sheet-schliessen"]').waitFor({ state: 'detached', timeout: 10_000 })

  // Switch to 2026 -> 2026 must still be untouched and show its fresh interview CTA (`cockpit-interview`)
  await selectTaxYear(page, 2026)
  await page.locator('[data-testid="cockpit-interview"]').waitFor({ state: 'visible', timeout: 10_000 })
  await page.locator('[data-testid="cockpit-interview"]').click()
  await answerBasis(page, { job: 'Angestellt', ausland: 'Nein', kinder: 'Nein', familienstand: 'Ledig' })

  // Fill LStB for 2026
  await waitForStromStep(page, 'lohnsteuerbescheinigung')
  await page.locator('[data-testid="lstb-bruttoarbeitslohn"]').waitFor({ state: 'visible', timeout: 10_000 })
  await page.locator('[data-testid="lstb-bruttoarbeitslohn"]').fill('80000')
  await page.locator('[data-testid="lstb-lohnsteuer"]').fill('18000')
  await page.locator('[data-testid="lstb-sozialversicherung"]').fill('14000')
  await page.locator('[data-testid="lstb-weiter"]').click()
  await waitForStromStep(page, 'arbeitsweg')
  await page.locator('[data-testid="arbeitstage-km"]').fill('10')
  await page.getByTestId('arbeitstage-transport-pkw').click()
  await page.locator('[data-testid="arbeitstage-weiter"]').click()

  // #452: the donations page offers 2025's amount with one tap.
  await chooseTopics(page, ['spenden'])
  await waitForStromStep(page, 'spenden')
  const priorYear = page.locator('[data-testid="wie-vorjahr-spenden-betrag"]')
  await priorYear.waitFor({ state: 'visible', timeout: 10_000 })
  await priorYear.click()
  const donation = await page.locator('[data-testid="katalog-input-spenden-betrag"]').inputValue()
  if (donation !== '300') fail(`[Scenario 23] „wie im Vorjahr“ should take over 300, the field shows "${donation}"`)
  await fillTopic(page, 'spenden', {})
  await waitForStromStep(page, 'fertig')

  // Attendance is unknown. A correction must land in the right field and may be left open.
  await page.getByTestId('strom-fahrten-A').click()
  await page.locator('[data-testid="arbeitstage-fahrtage"]:focus').waitFor({ state: 'visible', timeout: 10_000 })
  await page.getByRole('button', { name: 'Zurück', exact: true }).click()
  await page.getByTestId('strom-fahrten-A').waitFor({ state: 'visible', timeout: 10_000 })

  // Return to Cockpit and check 2026 now has `cockpit-weiter` (Angestellte)
  await leaveStrom(page)
  await page.locator('[data-testid="cockpit-kacheln"]').waitFor({ state: 'visible', timeout: 10_000 })
  await page.getByRole('tab', { name: 'Cockpit' }).click()
  await page.locator('[data-testid="cockpit-weiter"]').waitFor({ state: 'visible', timeout: 10_000 })

  // Switch back to 2025. `cockpit-weiter` is visible in both years by now, so it shows nothing about which year
  // holds what: each year's own answers do.
  await selectTaxYear(page, 2025)
  await page.locator('[data-testid="cockpit-weiter"]').waitFor({ state: 'visible', timeout: 10_000 })
  const answersOf = async (year) => {
    const response = await page.context().request.get(`${apiOrigin}/v1/steuerjahre/${year}/interview`, { headers: { origin: webOrigin } })
    if (!response.ok()) fail(`[Scenario 23] GET interview ${year} answered HTTP ${response.status()}`)
    return (await response.json()).answers
  }
  const [answers2025, answers2026] = [await answersOf(2025), await answersOf(2026)]
  if (answers2025.ausland !== 'Ja, in die Schweiz' || answers2025.spenden !== 'Ja') {
    fail(`[Scenario 23] 2025 must keep the Swiss path and its donation, got ausland=${answers2025.ausland} spenden=${answers2025.spenden}`)
  }
  // 2026 answered the donation itself, through „wie im Vorjahr“ above: it holds the amount it took over, and the
  // year's own answer to the foreign question shows that nothing of 2025's Swiss path leaked into it.
  if (answers2026.ausland !== 'Nein' || answers2026.spenden !== 'Ja' || Number(answers2026['spenden-betrag']) !== 300) {
    fail(`[Scenario 23] 2026 must hold only its own answers, got ausland=${answers2026.ausland} spenden=${answers2026.spenden} spenden-betrag=${answers2026['spenden-betrag']}`)
  }

  // A change in the shared master data must not rewrite either year's answers without confirmation.
  const button = (id) => page.getByTestId(id)
  await button('cockpit-stammdaten').click()
  await button('stammdaten-familienstand-verheiratet').click()
  await button('stammdaten-familienstandSeit').fill('12.06.2015')
  await button('kopplung-zusammen').click()
  const spouse = { vorname: 'Laura', nachname: 'Submaske', steuerid: '51234567891', geburtsdatum: '10.08.1988', beruf: 'Architektin' }
  for (const [field, value] of Object.entries(spouse)) await button('personb-' + field).fill(value)
  await awaitWrite(page, 'Scenario 23', { method: 'PUT', path: /\/steuerjahre\/2025\/kopplung\/person-b$/ }, () => button('personb-speichern').click())
  await saveMasterData(page, 'Scenario 23')
  await button('stammdaten-zurueck').click()
  await button('cockpit-familienstand').waitFor()
  await page.reload()
  const confirm = button('cockpit-familienstand-uebernehmen')
  await confirm.waitFor()
  if (await button('cockpit-fortschritt').count()) fail('[Scenario 23] conflicting marital status still shows progress')
  await button('cockpit-familienstand-pruefen').click()
  await button('stammdaten-familienstand-verheiratet').waitFor()
  await button('stammdaten-zurueck').click()

  // A rejected change leaves the warning and a working retry. Only the retry reaches the server.
  const answersPost = /\/steuerjahre\/2025\/interview\/antworten$/
  const conflict = (route) => route.request().method() === 'POST'
    ? route.fulfill({ status: 409, json: { message: 'Conflict' } })
    : route.continue()
  await page.route(answersPost, conflict)
  try {
    await confirm.click()
    await button('cockpit-familienstand-fehler').waitFor({ timeout: 10_000 })
    if ((await answersOf(2025)).familienstand !== 'Ledig') fail('[Scenario 23] changed status on failed save')
  } finally {
    await page.unroute(answersPost, conflict)
  }
  await awaitWrite(page, 'Scenario 23', { method: 'POST', path: answersPost }, () => confirm.click())
  await button('cockpit-familienstand').waitFor({ state: 'detached' })
  // A joint return can have different next steps. Wait for this year's interview, independent of the CTA.
  const [reloaded] = await Promise.all([
    page.waitForResponse(response => response.request().method() === 'GET' && new URL(response.url()).pathname === '/v1/steuerjahre/2025/interview'),
    page.reload(),
  ])
  if (!reloaded.ok() || (await reloaded.json()).answers.familienstand !== 'Verheiratet') fail('[Scenario 23] reload lost the confirmed status')
  await button('cockpit-year').waitFor()
  if (await button('cockpit-familienstand').count()) fail('[Scenario 23] conflict returned after reload')
  if ((await answersOf(2025)).familienstand !== 'Verheiratet' || (await answersOf(2026)).familienstand !== 'Ledig') {
    fail('[Scenario 23] only the selected year may take over the married status')
  }

  console.log('[Scenario 23] PASS: Guest-to-Account upgrade; 2025 and 2026 each hold their own answers.')
  await ctx.close()
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runStandaloneScenario('Scenario 23: Dialog Matrix — Guest Upgrade & Tax Year Isolation', runScenario23).catch((err) => {
    console.error(err)
    process.exit(1)
  })
}
