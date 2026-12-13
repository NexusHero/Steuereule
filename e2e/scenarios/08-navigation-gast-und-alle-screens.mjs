import { revealTopics } from '../harness/disclosures.mjs'
// Scenario 08: Exhaustive Navigation, Guest Flow, Profile, Security, Privacy, Legal, Device & Responsive Breakpoints
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  newContextAtBreakpoint,
  guardAgainst429,
  fail,
  skipSplash,
  registerAndOnboard,
  selectTaxYear2025,
  answerBasis,
  runStandaloneScenario,
} from './helpers/scenario-harness.mjs'
import { openCockpitTopic } from '../harness/flows.mjs'

export async function runScenario08(browser, webOrigin) {
  console.log('\n--- Scenario 08: Exhaustive Navigation, Every Screen, Back Buttons, Settings & Viewports ---')

  const guestCtx = await newContextAtBreakpoint(browser, 'm')
  const guestPage = await guestCtx.newPage()
  await skipSplash(guestPage, webOrigin)

  const guestButton = guestPage.locator('[data-testid="login-guest-link"]')
  await guestButton.waitFor({ state: 'visible', timeout: 10_000 })
  await guestButton.click()

  // A guest starts on the Strom's basis page (ADR-0089); after it the account wall follows.
  await answerBasis(guestPage, { job: 'Angestellt', ausland: 'Nein', kinder: 'Nein', familienstand: 'Ledig' })

  await guestPage.locator('text=Dein Weg:').waitFor({ state: 'visible', timeout: 10_000 })
  await guestPage.locator('[data-testid="konto-wand-spaeter"]').click()
  await guestPage.locator('[data-testid="cockpit-weiter"], [data-testid="cockpit-bescheid"]').first().waitFor({ state: 'visible', timeout: 10_000 })
  // The estimate needs an account: a guest reads that, not a load failure (design audit #682).
  await guestPage.locator('[data-testid="cockpit-erstattung-mit-konto"]').waitFor({ state: 'visible', timeout: 10_000 })
  if (await guestPage.locator('[data-testid="cockpit-erstattung-fehler"]').count()) throw new Error('a guest should not see the estimate as failed')
  await guestCtx.close()

  const ctx = await newContextAtBreakpoint(browser, 'l', { acceptDownloads: true })
  const page = await ctx.newPage()
  guardAgainst429(page, fail)

  await registerAndOnboard(
    page,
    {
      email: `du+qa.deep.${Date.now()}@beispiel.de`,
      firstName: 'Maximilian',
      lastName: 'Mustermann',
      taxId: '10234567890',
    },
    webOrigin,
    'scenario-08',
  )

  await selectTaxYear2025(page)

  await page.getByRole('tab', { name: 'Eule' }).click()
  // #476: the chat owns the screen; the privacy notice moved from the page into the top bar.
  await page.getByTestId('eule-privacy-badge').waitFor({ state: 'visible', timeout: 10_000 })

  await page.getByRole('tab', { name: 'Belege' }).click()
  await page.locator('[data-testid="belege-upload-card"]').waitFor({ state: 'visible', timeout: 10_000 })

  await page.getByRole('tab', { name: 'Profil' }).click()
  await page.locator('text=Maximilian Mustermann').waitFor({ state: 'visible', timeout: 10_000 })

  await page.locator('text=Angaben für die Steuererklärung').click()
  await page.locator('[data-testid="stammdaten-geburtsdatum"]').waitFor({ state: 'visible', timeout: 10_000 })
  await page.locator('[data-testid="stammdaten-zurueck"]').click()
  await page.locator('text=Maximilian Mustermann').waitFor({ state: 'visible', timeout: 10_000 })

  await page.locator('[data-testid="profil-sicherheit"]').click()
  // Every account has its second factor (ADR-0117): the screen shows it as on and offers to remove it, which asks for the password first.
  const twoFaButton = page.locator('[data-testid="zweifaktor-abschalten"]')
  await twoFaButton.waitFor({ state: 'visible', timeout: 10_000 })
  await twoFaButton.click()
  await page.locator('[data-testid="zweifaktor-abschalten-bestaetigen"]').waitFor({ state: 'visible', timeout: 10_000 })
  await page.locator('[data-testid="sicherheit-zurueck"]').click()
  await page.locator('text=Maximilian Mustermann').waitFor({ state: 'visible', timeout: 10_000 })

  await page.locator('[data-testid="profil-datenschutz"]').click()
  const exportJsonBtn = page.locator('text=Als JSON herunterladen')
  await exportJsonBtn.waitFor({ state: 'visible', timeout: 10_000 })
  await page.locator('text=Als PDF-Bericht herunterladen').waitFor({ state: 'visible', timeout: 10_000 })

  await page.locator('text=Konto & Daten löschen').click()
  const cancelDeleteBtn = page.locator('text=Abbrechen').first()
  await cancelDeleteBtn.waitFor({ state: 'visible', timeout: 10_000 })
  await cancelDeleteBtn.click()
  await exportJsonBtn.waitFor({ state: 'visible', timeout: 10_000 })
  await page.locator('[data-testid="datenschutz-zurueck"]').click()
  await page.locator('text=Maximilian Mustermann').waitFor({ state: 'visible', timeout: 10_000 })

  await page.getByRole('tab', { name: 'Cockpit' }).click()
  await page.locator('[data-testid="cockpit-interview"]').waitFor({ state: 'visible', timeout: 10_000 })

  const bescheidBtn = page.locator('[data-testid="cockpit-bescheid"]')
  await revealTopics(page, bescheidBtn)
  await bescheidBtn.waitFor({ state: 'visible', timeout: 10_000 })
  await bescheidBtn.click()
  await page.locator('[data-testid="bescheid-heading"]').waitFor({ state: 'visible', timeout: 10_000 })
  const anrechnungFeld = page.locator('[data-testid="bescheid-feld-anrechnung"]')
  await anrechnungFeld.fill('16000')
  await anrechnungFeld.blur()
  const steuerFeld = page.locator('[data-testid="bescheid-feld-festgesetzteSteuer"]')
  await steuerFeld.fill('15000')
  await steuerFeld.blur()
  // The refund follows from both: offered, taken with one press (ADR-0101 §22).
  await page.locator('[data-testid="bescheid-erstattung-vorschlag"]').waitFor({ state: 'visible', timeout: 10_000 })
  await page.locator('[data-testid="bescheid-erstattung-uebernehmen"]').click()
  await page.locator('[data-testid="bescheid-erstattung-vorschlag"]').waitFor({ state: 'detached', timeout: 10_000 })
  await page.locator('[data-testid="bescheid-zurueck"]').click()
  await page.locator('[data-testid="cockpit-interview"], [data-testid="cockpit-weiter"], [data-testid="cockpit-bescheid"]').first().waitFor({ state: 'visible', timeout: 10_000 })

  await openCockpitTopic(page, 'vermietung')
  await page.locator('text=Deine Vermietung').waitFor({ state: 'visible', timeout: 10_000 })
  // Inside the sheet the frame's „Schließen“ is the one way out (design audit #682).
  await page.locator('[data-testid="sheet-schliessen"]').click()
  await page.locator('[data-testid="sheet-schliessen"]').waitFor({ state: 'detached', timeout: 10_000 })
  await page.locator('[data-testid="cockpit-interview"], [data-testid="cockpit-weiter"], [data-testid="cockpit-bescheid"]').first().waitFor({ state: 'visible', timeout: 10_000 })

  await page.goto(`${webOrigin}/rechtliches/impressum`, { waitUntil: 'networkidle' })
  await page.locator('[data-testid="rechtliches-seite-impressum"]').waitFor({ state: 'visible', timeout: 10_000 })
  for (const legalPage of ['datenschutz', 'agb', 'hinweise']) {
    await page.locator(`[data-testid="rechtliches-link-${legalPage}"]`).click()
    await page.locator(`[data-testid="rechtliches-seite-${legalPage}"]`).waitFor({ state: 'visible', timeout: 10_000 })
  }
  await page.locator('[data-testid="rechtliches-zurueck"]').click()
  await page.waitForTimeout(500)

  await page.goto(`${webOrigin}/device`, { waitUntil: 'networkidle' })
  await page.locator('[data-testid="geraet-code-fehlt"]').waitFor({ state: 'visible', timeout: 10_000 })
  await page.goto(`${webOrigin}/device?user_code=TEST-1234`, { waitUntil: 'networkidle' })
  await page.locator('[data-testid="geraet-code-ungueltig"]').waitFor({ state: 'visible', timeout: 10_000 })

  for (const width of [375, 768, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto(`${webOrigin}/app`, { waitUntil: 'networkidle' })
    await page.locator('[data-testid="cockpit-interview"], [data-testid="cockpit-weiter"], [data-testid="cockpit-bescheid"]').first().waitFor({ state: 'visible', timeout: 10_000 })
  }

  // Submission gate guard (§ 3.6): direct visit to /app/steuerjahr/2025/ausdruck with open LStB redirects to Submission
  await page.goto(`${webOrigin}/app/steuerjahr/2025/ausdruck`, { waitUntil: 'networkidle' })
  const gatedPrintBtn = page.locator('[data-testid="abgabe-zum-ausdruck"]')
  await gatedPrintBtn.waitFor({ state: 'visible', timeout: 10_000 })
  if (!(await gatedPrintBtn.isDisabled())) {
    fail('[Scenario 08] Expected abgabe-zum-ausdruck to be disabled when LStB is still incomplete')
  }
  if (!page.url().includes('/app/steuerjahr/2025/abgabe')) {
    fail(`[Scenario 08] Expected redirect to /app/steuerjahr/2025/abgabe, got ${page.url()}`)
  }
  await page.locator('[data-testid="abgabe-zurueck"]').click()
  await page.locator('[data-testid="cockpit-interview"], [data-testid="cockpit-weiter"], [data-testid="cockpit-bescheid"]').first().waitFor({ state: 'visible', timeout: 10_000 })

  // Browser history check across full page loads: goto + reload + goBack returns to Cockpit
  await page.goto(`${webOrigin}/app/steuerjahr/2025/kapital`, { waitUntil: 'networkidle' })
  await page.locator('[data-testid="kapital-weiter"]').waitFor({ state: 'visible', timeout: 10_000 })
  await page.reload({ waitUntil: 'networkidle' })
  await page.locator('[data-testid="kapital-weiter"]').waitFor({ state: 'visible', timeout: 10_000 })
  await page.goBack({ waitUntil: 'networkidle' })
  await page.locator('[data-testid="cockpit-interview"], [data-testid="cockpit-weiter"], [data-testid="cockpit-bescheid"]').first().waitFor({ state: 'visible', timeout: 10_000 })
  // In-app navigation check: clicking Cockpit tile pushes /kapital and goBack pops to Cockpit
  await openCockpitTopic(page, 'kapital')
  await page.locator('[data-testid="kapital-weiter"]').waitFor({ state: 'visible', timeout: 10_000 })
  await page.goBack()
  await page.locator('[data-testid="sheet-schliessen"]').waitFor({ state: 'detached', timeout: 10_000 })
  await page.locator('[data-testid="cockpit-interview"], [data-testid="cockpit-weiter"], [data-testid="cockpit-bescheid"]').first().waitFor({ state: 'visible', timeout: 10_000 })

  console.log('\n[Scenario 08] PASS: Exhaustive navigation, all pages, subviews, settings, and back buttons verified.')
  await ctx.close()
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runStandaloneScenario('Scenario 08: Exhaustive Navigation & Guest Funnel', runScenario08).catch((err) => {
    console.error(err)
    process.exit(1)
  })
}
