// BFSG (Barrierefreiheitsstärkungsgesetz) & WCAG 2.2 AA Accessibility Gate
//
// Runs @axe-core/playwright against key SteuerEule screens (Login, Registration, Cockpit,
// SteuerEule Advisor & Chat, Belege, Profil) to block critical/serious semantic and
// interactive accessibility regressions (button names, form labels, ARIA roles/attributes,
// keyboard focusability).
import AxeBuilder from '@axe-core/playwright'
import {
  launchBrowser,
  closeBrowser,
  newContextAtBreakpoint,
  guardAgainst429,
  startStack,
  fail,
  skipSplash,
  registerAndOnboard,
  selectTaxYear2025,
} from '../scenarios/helpers/scenario-harness.mjs'

// React-Native-Web renders root view wrappers without a native HTML <main> landmark and
// controls contrast via design-system tokens tested in @steuereule/ui. We enforce all
// interactive, semantic, ARIA, form-label, and keyboard WCAG 2.2 A/AA rules.
const DISABLED_RNW_STRUCTURAL_RULES = [
  'landmark-one-main',
  'page-has-heading-one',
  'region',
  'color-contrast',
]

async function assertScreenAccessible(page, screenName) {
  await page.waitForTimeout(250)
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .disableRules(DISABLED_RNW_STRUCTURAL_RULES)
    .analyze()

  const blocking = results.violations.filter(
    (v) => v.impact === 'critical' || v.impact === 'serious',
  )

  if (blocking.length > 0) {
    const details = blocking
      .map(
        (v) =>
          `  - [${v.impact}] ${v.id}: ${v.help} (${v.helpUrl})\n` +
          v.nodes.map((n) => `      target: ${JSON.stringify(n.target)} html: ${n.html}`).join('\n'),
      )
      .join('\n')
    fail(`[a11y-audit] BFSG/WCAG 2.2 AA violation on screen "${screenName}":\n${details}`)
  }
  console.log(`[a11y-audit] PASS: ${screenName} (0 blocking WCAG 2.2 AA violations)`)
}

// Each comparison focuses its heading. One Tab must reach the first decision without a detour.
async function activateNext(page, button) {
  await button.waitFor()
  await page.keyboard.press('Tab')
  if (!await button.evaluate(element => element === document.activeElement)) fail('Tab did not reach the conflict action')
  await page.keyboard.press('Enter')
}

async function checkConcurrentEditors(page, ctx, origin) {
  const other = await ctx.newPage()
  const details = origin + '/app/profil/stammdaten'
  const field = (target, key) => target.locator('[data-testid="stammdaten-' + key + '"]')
  await Promise.all([page, other].map(tab => tab.goto(details, { waitUntil: 'networkidle' })))
  await field(page, 'beruf').fill('Autorin')
  await field(other, 'beruf').fill('Lehrerin')
  await field(other, 'telefon').fill('040123456')
  await field(other, 'speichern').click()
  await other.getByText('Gespeichert.', { exact: true }).waitFor()
  await other.close()
  await field(page, 'speichern').click()
  const compare = page.getByRole('button', { name: 'Änderungen vergleichen' })
  await activateNext(page, compare)
  const keep = page.getByRole('button', { name: 'Meinen Entwurf behalten' })
  await keep.waitFor()
  await assertScreenAccessible(page, 'Master data conflict')
  await page.setViewportSize({ width: 390, height: 844 })
  await assertScreenAccessible(page, 'Master data conflict on a phone')
  if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) fail('Comparison overflows the viewport')
  await activateNext(page, keep)
  await field(page, 'speichern').press('Enter')
  await page.getByText('Gespeichert.', { exact: true }).waitFor()
  await page.reload({ waitUntil: 'networkidle' })
  if ((await field(page, 'beruf').inputValue()) !== 'Autorin' || (await field(page, 'telefon').inputValue()) !== '040123456') {
    fail('The choice and the unrelated change must both survive a reload')
  }
}

async function main() {
  console.log('='.repeat(80))
  console.log('STARTING BFSG / WCAG 2.2 AA ACCESSIBILITY AUDIT (@axe-core/playwright)')
  console.log('='.repeat(80))

  const stack = await startStack()
  const browser = await launchBrowser()

  try {
    const ctx = await newContextAtBreakpoint(browser, 'l')
    const page = await ctx.newPage()
    guardAgainst429(page, fail)

    // 1. LoginScreen
    await skipSplash(page, stack.webOrigin)
    await page.locator('[data-testid="login-register-link"]').waitFor({ state: 'visible', timeout: 10_000 })
    await assertScreenAccessible(page, 'LoginScreen')

    // 2. RegistrationScreen + Onboarding + CockpitScreen
    await registerAndOnboard(
      page,
      {
        email: `du+a11y.bfsg.${Date.now()}@beispiel.de`,
        firstName: 'Hannah',
        lastName: 'Barrierefrei',
        taxId: '91234567890',
      },
      stack.webOrigin,
      'a11y-audit',
    )
    await selectTaxYear2025(page)
    await assertScreenAccessible(page, 'CockpitScreen')

    // 3. OwlModeScreen: the chat as the main surface, then the workbench opened from the title bar
    await page.getByRole('tab', { name: 'Eule' }).click()
    await page.locator('[data-testid="eule-more"]').waitFor({ state: 'visible', timeout: 10_000 })
    await page.locator('[data-testid="advisor-chat-panel"]').waitFor({ state: 'visible', timeout: 10_000 })
    await assertScreenAccessible(page, 'OwlModeScreen (AdvisorChatPanel)')

    // The workbench (hints, drafts) opens from the title bar (#476); audit it where it is shown.
    const more = page.getByTestId('eule-more')
    const actions = page.getByTestId('eule-actions')
    await more.click()
    await actions.waitFor({ state: 'visible' })
    await actions.getByTestId('eule-privacy-badge').focus()
    await page.keyboard.press('Escape')
    await actions.waitFor({ state: 'hidden' })
    if (!await more.evaluate((button) => document.activeElement === button)) fail('Escape must return focus to More')
    await more.click()
    await page.locator('[data-testid="eule-hints-pill"]').click()
    await page.locator('[data-testid="eule-workbench-panel"], [data-testid="eule-workbench-sheet"]').first().waitFor({ state: 'visible', timeout: 10_000 })
    await assertScreenAccessible(page, 'OwlModeScreen (Hinweise)')

    // 4. BelegeScreen
    await page.getByRole('tab', { name: 'Belege' }).click()
    await page.locator('[data-testid="belege-upload-card"]').waitFor({ state: 'visible', timeout: 10_000 })
    await assertScreenAccessible(page, 'BelegeScreen')

    // 5. ProfilScreen
    await page.getByRole('tab', { name: 'Profil' }).click()
    await page.locator('text=Hannah Barrierefrei').waitFor({ state: 'visible', timeout: 10_000 })
    await assertScreenAccessible(page, 'ProfilScreen')

    await checkConcurrentEditors(page, ctx, stack.webOrigin)

    await ctx.close()
    console.log('\n' + '='.repeat(80))
    console.log('BFSG / WCAG 2.2 AA ACCESSIBILITY AUDIT PASSED ON ALL KEY SCREENS!')
    console.log('='.repeat(80) + '\n')
  } finally {
    await closeBrowser(browser)
    if (typeof stack.stop === 'function') {
      await stack.stop()
    }
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
