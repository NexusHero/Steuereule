import { revealTopics } from '../harness/disclosures.mjs'
// Scenario 22: Deep Dialog Matrix — CRUD & Chip Permutations in Detail Screens
// Tests ChildrenScreen multi-child CRUD & chip toggles, CapitalScreen owner toggles,
// RentalScreen multi-object & AfA toggles, and AssessmentScreen (Bescheidvergleich) field/status/unclear interactions.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  fail,
  awaitWrite,
  readStored,
  selectTaxYear2025,
  openTile,
  answerBasis,
  runStandaloneScenario,
} from './helpers/scenario-harness.mjs'
import { startPersona, completeLstb, pauseStromAtCommute, saveCapitalFields } from './helpers/persona-steps.mjs'
import { openCockpitTopic } from '../harness/flows.mjs'

export async function runScenario22(browser, webOrigin) {
  console.log('\n--- Scenario 22: Dialog Matrix — CRUD & Chip Permutations in Detail Screens ---')
  const { ctx, page } = await startPersona(browser, webOrigin, 'scenario-22', {
    email: `du+matrix.crud.${Date.now()}@beispiel.de`, firstName: 'Nadine', lastName: 'Detailmaske', taxId: '04452397686',
  })

  await selectTaxYear2025(page)

  // Complete Interview with 2 oder mehr Kinder + Verheiratet
  await page.locator('[data-testid="cockpit-interview"]').click()
  // The Strom (ADR-0089): the basis page asks what Person B does as well (ADR-0088).
  await answerBasis(page, { job: 'Angestellt', ausland: 'Nein', kinder: '2 oder mehr', familienstand: 'Verheiratet', 'partner-job': 'Nicht berufstätig' })

  // LStB in the Strom, then pause it: this scenario is about the detail masks behind the cockpit,
  // each opened as a sheet and closed back to the cockpit -> back to Cockpit via TabBar
  await completeLstb(page, { grossWage: '64000', wageTax: '12000', socialSecurity: '12500' })
  await pauseStromAtCommute(page)

  // --- 1. ChildrenScreen: Add 2 Children with Chip Permutations ---
  await openCockpitTopic(page, 'kinder')

  // Child 1: Lukas (toggle chips before saving)
  await page.locator('[data-testid="kind-vorname"]').waitFor({ state: 'visible', timeout: 10_000 })
  await page.locator('[data-testid="kind-vorname"]').fill('Lukas')
  await page.locator('[data-testid="kind-nachname"]').fill('Detailmaske')
  await page.locator('[data-testid="kind-geburtsdatum"]').fill('15.05.2016')
  await page.locator('[data-testid="kind-steuerid"]').fill('10234567890')
  await page.locator('[data-testid="kind-weitere-angaben"]').click() // short form first: optional amounts open on request
  await page.locator('[data-testid="kind-kindergeld"]').fill('3060')
  await page.locator('[data-testid="kind-verhaeltnis-2"]').click() // Pflegekind
  await page.locator('[data-testid="kind-verhaeltnis-1"]').click() // Leibliches Kind
  await page.locator('[data-testid="kind-inland-nein"]').click()
  await page.locator('[data-testid="kind-inland-ja"]').click()
  // UX review H3: the married household is known from the interview, so the single-parent questions stay hidden.
  await page.locator('[data-testid="kind-familienkasse"]').fill('Familienkasse Berlin')
  const savedChild1 = await awaitWrite(page, 'Scenario 22', { method: 'POST', path: /\/steuerjahre\/2025\/kinder$/ }, () => page.locator('[data-testid="kind-speichern"]').click())

  // Child 2: Mia via "+ Weiteres Kind"
  await page.locator('[data-testid="kind-neu"]').waitFor({ state: 'visible', timeout: 10_000 })
  await page.locator('[data-testid="kind-neu"]').click()
  await page.locator('[data-testid="kind-vorname"]').fill('Mia')
  await page.locator('[data-testid="kind-nachname"]').fill('Detailmaske')
  await page.locator('[data-testid="kind-geburtsdatum"]').fill('20.09.2020')
  await page.locator('[data-testid="kind-steuerid"]').fill('51234567891')
  await page.locator('[data-testid="kind-weitere-angaben"]').click() // short form first: optional amounts open on request
  await page.locator('[data-testid="kind-kindergeld"]').fill('3060')
  await page.locator('[data-testid="kind-verhaeltnis-1"]').click()
  await page.locator('[data-testid="kind-inland-ja"]').click()
  // UX review H3: the married household is known from the interview, so the single-parent questions stay hidden.
  await page.locator('[data-testid="kind-familienkasse"]').fill('Familienkasse Berlin')
  await awaitWrite(page, 'Scenario 22', { method: 'POST', path: /\/steuerjahre\/2025\/kinder$/ }, () => page.locator('[data-testid="kind-speichern"]').click())

  await page.locator('[data-testid="kinder-weiter"]').click()
  await page.locator('[data-testid="sheet-schliessen"]').waitFor({ state: 'detached', timeout: 10_000 })
  const children = await readStored(page, 'Scenario 22', savedChild1, '/v1/steuerjahre/2025/kinder')
  const firstNames = children.kinder.map((child) => child.firstName).sort()
  if (firstNames.join(',') !== 'Lukas,Mia') fail(`[Scenario 22] expected the two children Lukas and Mia stored, got ${JSON.stringify(firstNames)}`)
  console.log('[Scenario 22] Verified: both children are stored after the chip toggles.')

  // --- 2. CapitalScreen: Prompt resolution + Fields & Unklar Toggles ---
  await openCockpitTopic(page, 'kapital')

  const kapPrompt = page.locator('[data-testid="kapital-frage-beantworten"]')
  await kapPrompt.waitFor({ state: 'visible', timeout: 10_000 })
  await kapPrompt.click()
  await page.locator('[data-testid="katalog-option-einkuenfte-Beides"]').waitFor({ state: 'visible', timeout: 10_000 })
  await page.locator('[data-testid="katalog-option-einkuenfte-Beides"]').click()
  await page.locator('[data-testid="katalog-option-kap-depot-Deutscher Broker"]').waitFor({ state: 'visible', timeout: 10_000 })
  await page.locator('[data-testid="katalog-option-kap-depot-Deutscher Broker"]').click()
  await page.locator('[data-testid="katalog-option-vermietung-art-Mehrere"]').waitFor({ state: 'visible', timeout: 10_000 })
  await page.locator('[data-testid="katalog-option-vermietung-art-Mehrere"]').click()

  await page.locator('[data-testid="kapital-kapitalertraege"]').waitFor({ state: 'visible', timeout: 10_000 })
  await saveCapitalFields(page, [
    ['kapital-kapitalertraege', '4200'],
    ['kapital-sparerPauschbetrag', '2000'],
    ['kapital-kapitalertragsteuer', '550'],
    ['kapital-solidaritaetszuschlag', '30'],
    ['kapital-kirchensteuer', '0'],
  ])
  await page.locator('[data-testid="sheet-schliessen"]').waitFor({ state: 'detached', timeout: 10_000 })
  console.log('[Scenario 22] Verified: CapitalScreen inline catalog gate and field persistence.')

  // --- 2b. RentalScreen: Multi-object creation & AfA chip toggles ---
  await openCockpitTopic(page, 'vermietung')
  await page.locator('[data-testid="objekt-hinzufuegen"]').waitFor({ state: 'visible', timeout: 10_000 })
  await page.getByTestId('vermietung-objekt-offen').waitFor()
  await page.locator('[data-testid="objekt-hinzufuegen"]').click()
  await page.getByTestId('vermietung-objekt-offen').waitFor({ state: 'hidden' })
  await page.locator('[data-testid="vermietung-0-mieteinnahmen"]').waitFor({ state: 'visible', timeout: 10_000 })
  const savedRent = await awaitWrite(page, 'Scenario 22', { method: 'PUT', path: /\/steuerjahre\/2025\/vermietung\/objekte\/[^/]+\/mieteinnahmen$/ }, async () => {
    await page.locator('[data-testid="vermietung-0-mieteinnahmen"]').fill('14400')
    await page.locator('[data-testid="vermietung-0-mieteinnahmen"]').blur()
  })
  await page.locator('[data-testid="vermietung-afa-wie-vorjahr-nein"]').click()
  await page.getByTestId('vermietung-0-afa-beleg').waitFor()
  await page.getByTestId('vermietung-0-afa-offen').waitFor()
  await page.locator('[data-testid="vermietung-afa-wie-vorjahr-ja"]').click()
  await page.getByTestId('vermietung-0-afa-beleg').waitFor({ state: 'hidden' })
  await page.getByTestId('vermietung-0-afa-offen').waitFor({ state: 'hidden' })
  await page.locator('[data-testid="vermietung-weiter"]').click()
  await page.locator('[data-testid="sheet-schliessen"]').waitFor({ state: 'detached', timeout: 10_000 })
  const rental = await readStored(page, 'Scenario 22', savedRent, '/v1/steuerjahre/2025/vermietung')
  if (rental.properties.length !== 1) fail(`[Scenario 22] expected one rental object stored, got ${rental.properties.length}`)
  console.log('[Scenario 22] Verified: the rental object and its rent are stored.')

  // --- 3. AssessmentScreen (Bescheidvergleich): Fields, Unlesbar Toggle & Date Frist ---
  await revealTopics(page, page.getByTestId('cockpit-bescheid'))
  await page.locator('[data-testid="cockpit-bescheid"]').waitFor({ state: 'visible', timeout: 10_000 })
  await page.locator('[data-testid="cockpit-bescheid"]').click()

  await page.locator('text=Dein Steuerbescheid').waitFor({ state: 'visible', timeout: 10_000 })
  const datumInput = page.locator('[data-testid="bescheid-datum"]')
  const savedDate = await awaitWrite(page, 'Scenario 22', { method: 'PUT', path: /\/steuerjahre\/2025\/bescheid\/datum$/ }, async () => {
    await datumInput.fill('15.05.2026')
    await datumInput.blur()
  })

  const steuerInput = page.getByLabel(/Festgesetzte Einkommensteuer/i)
  await awaitWrite(page, 'Scenario 22', { method: 'PUT', path: /\/steuerjahre\/2025\/bescheid\/feld\/[^/]+$/ }, async () => {
    await steuerInput.fill('14500')
    await steuerInput.blur()
  })

  for (const [field, text, cents] of [['anrechnung', '9.810,50', 981050], ['erstattung', '-250,01', -25001]]) {
    const input = page.getByTestId('bescheid-feld-' + field)
    const saved = await awaitWrite(page, 'Scenario 22', { method: 'PUT', path: /\/bescheid\/feld\/(anrechnung|erstattung)$/ }, async () => {
      await input.fill(text)
      await input.blur()
    })
    if (saved.request().postDataJSON().value?.cent !== cents) fail('[Scenario 22] lost notice cents before saving ' + field)
    const fresh = await readStored(page, 'Scenario 22', saved, '/v1/steuerjahre/2025/bescheid')
    if (fresh.fields.find((item) => item.id === field)?.value !== cents / 100) fail('[Scenario 22] lost notice cents reading ' + field)
  }
  console.log('[Scenario 22] Verified: payroll credit and a negative settlement retain both fractional digits.')

  // "Unlesbar" on one field is a write of its own.
  await awaitWrite(page, 'Scenario 22', { method: 'PUT', path: /\/steuerjahre\/2025\/bescheid\/feld\/[^/]+$/ }, () => page.locator('text=Unlesbar').first().click())
  const assessment = await readStored(page, 'Scenario 22', savedDate, '/v1/steuerjahre/2025/bescheid')
  if (assessment.assessmentDate === null) fail('[Scenario 22] expected the date of the Bescheid stored')

  await page.getByLabel('Zurück').click()
  await page.locator('[data-testid="cockpit-erstattung"]').waitFor({ state: 'visible', timeout: 10_000 })

  // --- 4. Slice 4: Closing a Sheet via button and Escape flushes active input PUT without prior blur ---
  await openTile(page, 'lstb')
  const grossInput = page.locator('[data-testid="lstb-bruttoarbeitslohn"]')
  await grossInput.waitFor({ state: 'visible', timeout: 10_000 })
  await grossInput.fill('65000')
  await Promise.all([
    page.waitForResponse(
      (res) => res.url().includes('/lstb') && res.request().method() === 'PUT' && res.status() < 400,
      { timeout: 10_000 },
    ),
    page.locator('[data-testid="sheet-schliessen"]').click(),
  ])
  await page.locator('[data-testid="sheet-schliessen"]').waitFor({ state: 'detached', timeout: 10_000 })
  await page.waitForLoadState('networkidle').catch(() => {})

  await openTile(page, 'lstb')
  await page.locator('[data-testid="lstb-bruttoarbeitslohn"]').waitFor({ state: 'visible', timeout: 10_000 })
  if ((await page.locator('[data-testid="lstb-bruttoarbeitslohn"]').inputValue()) !== '65000') {
    fail('[Scenario 22] Expected Sheet close button to auto-save focused input value 65000')
  }

  await page.locator('[data-testid="lstb-bruttoarbeitslohn"]').fill('64000')
  await Promise.all([
    page.waitForResponse(
      (res) => res.url().includes('/lstb') && res.request().method() === 'PUT' && res.status() < 400,
      { timeout: 10_000 },
    ),
    page.keyboard.press('Escape'),
  ])
  await page.locator('[data-testid="sheet-schliessen"]').waitFor({ state: 'detached', timeout: 10_000 })
  await page.waitForLoadState('networkidle').catch(() => {})

  await openTile(page, 'lstb')
  await page.locator('[data-testid="lstb-bruttoarbeitslohn"]').waitFor({ state: 'visible', timeout: 10_000 })
  if ((await page.locator('[data-testid="lstb-bruttoarbeitslohn"]').inputValue()) !== '64000') {
    fail('[Scenario 22] Expected Escape key on Sheet to auto-save focused input value 64000')
  }
  await page.locator('[data-testid="sheet-schliessen"]').click()
  await page.locator('[data-testid="sheet-schliessen"]').waitFor({ state: 'detached', timeout: 10_000 })
  console.log('[Scenario 22] Verified: Sheet close button and Escape auto-save focused inputs.')

  console.log('[Scenario 22] PASS: children, rental object and Bescheid fields stored; closing a sheet saves the focused input.')

  await ctx.close()
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runStandaloneScenario('Scenario 22: Dialog Matrix — CRUD & Detail Screens', runScenario22).catch((err) => {
    console.error(err)
    process.exit(1)
  })
}
