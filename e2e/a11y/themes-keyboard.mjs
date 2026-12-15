import { assertReviewControls } from '../harness/review-controls.mjs'
// Accessibility in both themes and keyboard use of the sheets (#450 Teil 4).
//   Row A — axe (WCAG 2.1 A/AA, same rule set as bfsg-wcag-audit.mjs) on every main screen and two
//           sheets, once with prefers-color-scheme light and once dark (profile on „System“).
//   Row B — keyboard only through a sheet: Tab keeps the focus inside, Escape closes it.
import AxeBuilder from '@axe-core/playwright'
import { launchBrowser, closeBrowser, guardAgainst429 } from '../harness/browser.mjs'
import { startStack } from '../harness/stack.mjs'
import { fail, waitForBucketHeadroom } from '../harness/rate-limit.mjs'
import { skipSplash, submitLoginWithSecondFactor } from '../harness/flows.mjs'
import { PASSWORD, createAccount } from '../harness/api-account.mjs'

const AUTH_BUCKET = { windowMs: 10_000, max: 3, shared: true }
const TAG = 'a11y-themes'
// The cockpit opens on the last completed year since UX review K2 (2025 on 2026-11-14).
const YEAR = 2025
// Same exceptions as bfsg-wcag-audit.mjs: RN-Web has no <main> landmark; contrast is tested on the
// design tokens in @steuereule/ui for both themes.
const BODY_BACKGROUND = { light: 'rgb(255, 255, 255)', dark: 'rgb(27, 27, 34)' }
const DISABLED_RULES = ['landmark-one-main', 'page-has-heading-one', 'region', 'color-contrast']

const SCREENS = [
  { name: 'Cockpit', path: '/app' },
  { name: 'LStB (Sheet)', path: `/app/steuerjahr/${YEAR}/lstb` },
  { name: 'Arbeitstage (Sheet)', path: `/app/steuerjahr/${YEAR}/arbeitstage` },
  { name: 'Katalog Sonderausgaben', path: `/app/steuerjahr/${YEAR}/katalog/sonderausgaben` },
  { name: 'Stammdaten', path: `/app/steuerjahr/${YEAR}/stammdaten` },
  { name: 'Abgabe', path: `/app/steuerjahr/${YEAR}/abgabe` },
  { name: 'Kinder', path: `/app/steuerjahr/${YEAR}/kinder` },
  { name: 'Eule', path: '/app/eule' },
  { name: 'Belege', path: '/app/belege' },
  { name: 'Profil', path: '/app/profil' },
  { name: 'Sicherheit', path: '/app/profil/sicherheit' },
  { name: 'Datenschutz', path: '/app/profil/datenschutz' },
  { name: 'Impressum', path: '/rechtliches/impressum' },
]

async function account(apiOrigin, webOrigin, sql) {
  const { email, api } = await createAccount({ apiOrigin, webOrigin, sql, tag: TAG })
  for (const [questionId, value] of [['job', 'Angestellt'], ['ausland', 'Nein'], ['kinder', 'Nein'], ['familienstand', 'Ledig']]) {
    const r = await api.post(`/v1/steuerjahre/${YEAR}/interview/antworten`, { data: { questionId, value } })
    if (!r.ok()) fail(`interview ${questionId} answered ${r.status()}`)
  }
  return { email, api }
}

async function signIn(browser, webOrigin, email, colorScheme) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme })
  const page = await ctx.newPage()
  guardAgainst429(page, fail, '/api/auth/')
  await skipSplash(page, webOrigin)
  await waitForBucketHeadroom(AUTH_BUCKET, 'sign-in/email', TAG)
  await submitLoginWithSecondFactor(page, email, PASSWORD, TAG)
  await page.waitForURL((u) => u.pathname === '/app', { timeout: 15_000 })
  return { ctx, page }
}

async function axe(page, label) {
  await page.waitForTimeout(300)
  await assertReviewControls(page)
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).disableRules(DISABLED_RULES).analyze()
  return results.violations
    .filter((v) => v.impact === 'critical' || v.impact === 'serious')
    .map((v) => `${label}: [${v.impact}] ${v.id} — ${v.help} ${v.nodes.slice(0, 2).map((n) => JSON.stringify(n.target)).join(' ')}`)
}

// T-45: run on the same account and page. Record element identifiers only, never input values.
async function checkWidths(page, label, problems) {
  for (const width of [320, 375, 390, 430, 768, 1280]) {
    await page.setViewportSize({ width, height: width < 400 ? 700 : 900 })
    await page.waitForFunction(expected => document.documentElement.clientWidth === expected, width)
    // React Native updates the breakpoint after the DOM viewport changes. Wait for
    // the desktop sidebar to leave, then measure the actual narrow layout.
    if (label.startsWith('Eule') && width <= 430) await page.getByTestId('eule-project-sidebar').waitFor({ state: 'hidden', timeout: 5000 })
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
    const clipped = await page.evaluate(() => {
      const result = []
      const viewport = document.documentElement.clientWidth
      if (document.documentElement.scrollWidth > viewport + 1) result.push('document')
      for (const control of document.querySelectorAll('button, input, [role="button"], [role="checkbox"]')) {
        const rect = control.getBoundingClientRect()
        if (!rect.width || !rect.height || rect.bottom < 0 || rect.top >= innerHeight || control.closest('[aria-hidden="true"], [inert]')) continue
        if (rect.left >= -1 && rect.right <= viewport + 1) continue
        // Intentionally scrollable tab strips are reachable without page overflow.
        let parent = control.parentElement
        while (parent && !(['auto', 'scroll'].includes(getComputedStyle(parent).overflowX) && parent.scrollWidth > parent.clientWidth)) parent = parent.parentElement
        if (!parent) result.push(control.dataset.testid ?? control.getAttribute('role') ?? control.tagName)
      }
      return result
    })
    if (clipped.length) problems.push(`${label} @ ${width}px: ${clipped.join(', ')}`)
  }
}

async function main() {
  const { apiOrigin, webOrigin, sql, stop } = await startStack()
  const browser = await launchBrowser()
  try {
    const user = await account(apiOrigin, webOrigin, sql)

    // Row A — axe in both themes.
    const problems = []
    for (const scheme of ['light', 'dark']) {
      const { ctx, page } = await signIn(browser, webOrigin, user.email, scheme)
      for (const screen of SCREENS) {
        await page.goto(`${webOrigin}${screen.path}`, { waitUntil: 'networkidle' })
        await page.locator('[data-testid="screen-container"], [role="tablist"]').first().waitFor({ state: 'visible', timeout: 15_000 })
        const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
        if (background !== BODY_BACKGROUND[scheme]) problems.push(`${screen.name} (${scheme}): body background ${background}, expected the ${scheme} theme`)
        problems.push(...(await axe(page, `${screen.name} (${scheme})`)))
        await checkWidths(page, `${screen.name} (${scheme})`, problems)
      }
      await ctx.close()
      console.log(`[${TAG}] ${scheme}: ${SCREENS.length} screens audited`)
    }
    if (problems.length > 0) fail(`Row A — WCAG 2.1 AA violations:\n  ${problems.join('\n  ')}`)
    console.log(`[${TAG}] ✅ Row A — ${SCREENS.length} screens × light/dark without critical or serious violations`)

    // Row B — keyboard only through the LStB sheet.
    const { ctx, page } = await signIn(browser, webOrigin, user.email, 'light')
    await page.goto(`${webOrigin}/app/steuerjahr/${YEAR}/lstb`, { waitUntil: 'networkidle' })
    const dialog = page.locator('[role="dialog"]').first()
    await dialog.waitFor({ state: 'visible', timeout: 15_000 })
    await page.locator('[data-testid="lstb-bruttoarbeitslohn"]').focus()
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press(i % 7 === 6 ? 'Shift+Tab' : 'Tab')
      const inside = await dialog.evaluate((el) => el.contains(document.activeElement))
      if (!inside) fail(`Row B: after ${i + 1} Tab presses the focus left the sheet (${await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 120))})`)
    }
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'detached', timeout: 10_000 })
    await page.waitForURL((u) => u.pathname === '/app', { timeout: 10_000 })
    console.log(`[${TAG}] ✅ Row B — 40 Tab/Shift+Tab presses stay in the sheet; Escape closes it`)
    await ctx.close()

    await user.api.dispose()
    console.log(`[${TAG}] PASS — accessibility in both themes and keyboard use of the sheets verified.`)
  } finally {
    await closeBrowser(browser)
    await stop()
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
