// Scenario 28: Jonas & Mira Lang, both employed, 60.000 € and 25.000 € (#651, the tax class calculator).
// The Strom asks the couple for their tax classes. The calculator then shows all four combinations with one annual
// tax, marks III/V as the current one and says that III/V makes the return mandatory (§ 46 Abs. 2 Nr. 3a EStG).
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { fail, answerBasis, chooseTopics, waitForStromStep, runStandaloneScenario, saveMasterData } from './helpers/scenario-harness.mjs'
import { startPersona, completeLstb, completeCommuteDistance } from './helpers/persona-steps.mjs'

const COMBINATIONS = ['III/V', 'V/III', 'IV/IV', 'IV/IV-Faktor']
const MANDATORY = ['III/V', 'V/III', 'IV/IV-Faktor']

/** Answers the tax class question on the open catalog page and returns the tax year of the saved answer. */
async function answerTaxClasses(page, { steuerklassen: value }) {
  const option = page.locator(`[data-testid="katalog-option-steuerklassen-${value}"]`)
  await option.waitFor({ state: 'visible', timeout: 10_000 })
  const [answered] = await Promise.all([
    page.waitForResponse((res) => res.request().method() === 'POST' && new URL(res.url()).pathname.endsWith('/interview/antworten'), { timeout: 15_000 }),
    option.click(),
  ])
  if (!answered.ok()) fail(`Scenario 28: saving the tax classes ${value} answered HTTP ${answered.status()}`)
  const body = JSON.parse(answered.request().postData() ?? '{}')
  if (body.questionId !== 'steuerklassen' || body.value !== value) fail(`Scenario 28: saved ${JSON.stringify(body)} instead of steuerklassen=${value}`)
  // A saved answer ends the one-question entry: the app leaves the catalog on its own. Waiting for that keeps the next
  // navigation from racing it (net::ERR_ABORTED in CI run 46974654128).
  await page.waitForURL((url) => !url.pathname.includes('/katalog/'), { timeout: 15_000 })
  const year = new URL(answered.url()).pathname.match(/steuerjahre\/(\d{4})\//)?.[1]
  if (!year) fail(`Scenario 28: no tax year in ${answered.url()}`)
  return year
}

/** All four combinations shown, the current one marked, and the § 46 Abs. 2 Nr. 3a EStG duty on the right ones. */
async function assertVariants(page, currentCombination) {
  for (const combination of COMBINATIONS) {
    const card = page.locator(`[data-testid="variante-${combination}"]`)
    await card.waitFor({ state: 'visible', timeout: 10_000 })
    const mandatory = (await card.locator('[data-testid="pflichtveranlagung"]').count()) > 0
    if (mandatory !== MANDATORY.includes(combination)) fail(`Scenario 28: ${combination} should ${MANDATORY.includes(combination) ? '' : 'not '}make the return mandatory`)
    await card.locator('[data-testid="variante-aktuell"]').first().waitFor({ state: combination === currentCombination ? 'visible' : 'detached', timeout: 10_000 })
  }
}

export async function runScenario28(browser, webOrigin) {
  console.log('\n--- Scenario 28: Jonas & Mira Lang (tax class calculator, 60.000 € / 25.000 €) ---')
  const { ctx, page } = await startPersona(browser, webOrigin, 'scenario-28', {
    email: `du+jonas.lang.${Date.now()}@beispiel.de`, firstName: 'Jonas', lastName: 'Lang', taxId: '04452397686',
  })

  await page.locator('[data-testid="cockpit-interview"]').click()
  await answerBasis(page, { job: 'Angestellt', ausland: 'Nein', kinder: 'Nein', familienstand: 'Verheiratet', 'partner-job': 'Angestellt', 'partner-ausland': 'Nein' })
  await completeLstb(page, { grossWage: '60000', wageTax: '7500', socialSecurity: '12300' })
  await completeCommuteDistance(page, '10')
  await chooseTopics(page, [])
  await waitForStromStep(page, 'fertig')

  // Both spouses earn wages: the summary asks for the tax classes and leads to the question.
  await page.locator('[data-testid="strom-steuerklassen"]').click()
  const year = await answerTaxClasses(page, { steuerklassen: 'III/V' })

  // From the household: the married couple gets the calculator in the Stammdaten. The catalog has led back to the cockpit.
  await page.locator('[data-testid="cockpit-stammdaten"]').click()
  await page.locator('[data-testid="stammdaten-familienstand-verheiratet"]').waitFor({ state: 'visible', timeout: 10_000 })
  await page.locator('[data-testid="stammdaten-familienstand-verheiratet"]').click()
  await saveMasterData(page, 'Scenario 28')
  await page.locator('[data-testid="steuerklassen-rechner-oeffnen"]').click()

  // A's wage comes from the Lohnsteuerbescheinigung; without a coupling B's wage is typed in (API-3).
  const grossA = page.locator('[data-testid="brutto-a"]')
  await grossA.waitFor({ state: 'visible', timeout: 10_000 })
  await page.waitForFunction(() => document.querySelector('[data-testid="brutto-a"]')?.value === '60.000', null, { timeout: 10_000 })
  await page.locator('[data-testid="zeitpunkt-hinweis"]').waitFor({ state: 'visible', timeout: 10_000 })
  const grossB = page.locator('[data-testid="brutto-b"]')
  const [compared] = await Promise.all([
    page.waitForResponse(
      (res) => res.request().method() === 'GET' && new URL(res.url()).pathname.endsWith('/steuerklassenvergleich') && new URL(res.url()).searchParams.get('bruttoBCent') === '2500000',
      { timeout: 15_000 },
    ),
    grossB.fill('25000'),
  ])
  if (!compared.ok()) fail(`Scenario 28: the comparison answered HTTP ${compared.status()}`)
  const comparison = await compared.json()
  if (comparison.kind !== 'vergleich') fail(`Scenario 28: expected a comparison, got ${JSON.stringify(comparison).slice(0, 300)}`)
  if (comparison.current !== 'III/V') fail(`Scenario 28: expected III/V as the current combination, got ${comparison.current}`)
  if (comparison.source?.grossA !== 'lstb' || comparison.source?.grossB !== 'eingabe') fail(`Scenario 28: unexpected sources ${JSON.stringify(comparison.source)}`)
  await assertVariants(page, 'III/V')
  // One tax for the year in every variant: the classes shift when it is paid, they save nothing.
  const annual = (await page.locator('[data-testid="jahressteuer"]').textContent())?.trim()
  if (!annual) fail('Scenario 28: the annual tax is not shown')
  await page.locator('[data-testid="lohnersatz-hinweis"]').waitFor({ state: 'visible', timeout: 10_000 })

  // The answer changed in the interview moves the mark: every other combination in turn.
  const changes = [
    { answer: { steuerklassen: 'V/III' }, combination: 'V/III' },
    { answer: { steuerklassen: 'IV/IV' }, combination: 'IV/IV' },
    { answer: { steuerklassen: 'IV/IV mit Faktor' }, combination: 'IV/IV-Faktor' },
  ]
  for (const { answer, combination } of changes) {
    await page.goto(`${webOrigin}/app/steuerjahr/${year}/katalog/steuerklassen?revisit=1`, { waitUntil: 'networkidle' })
    await answerTaxClasses(page, answer)
    await page.goto(`${webOrigin}/app/steuerjahr/${year}/steuerklassen-rechner`, { waitUntil: 'networkidle' })
    await page.locator('[data-testid="brutto-b"]').fill('25000')
    await assertVariants(page, combination)
  }
  console.log(`[Scenario 28] PASS: four variants, III/V current and mandatory, the mark follows the answer, annual tax ${annual}.`)

  await ctx.close()
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runStandaloneScenario('Scenario 28: Jonas & Mira Lang (tax class calculator)', runScenario28).catch((err) => {
    console.error(err)
    process.exit(1)
  })
}
