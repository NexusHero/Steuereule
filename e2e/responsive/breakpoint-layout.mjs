import { revealRegistration } from '../harness/disclosures.mjs'
// Responsive breakpoint layout gate (ADR-0014).
//
// Proves that the useBreakpoint hook + screen-level structural switch produce the
// correct maxWidth at different viewport widths. Tests REAL browser rendering — not
// just the hook's resolveBreakpoint pure function (which is covered by unit tests in
// @steuereule/ui), but the full chain: viewport → useWindowDimensions → hook →
// StyleSheet → rendered element.
//
// Coverage today is LoginScreen only — App.tsx has no URL routing, so every route this
// script can reach without driving a real flow through the app lands on the same
// screen. Add more screens' maxWidth coverage here as their flows become reachable
// (see `continueAsGuestThroughOnboarding` below for the click-through pattern).
//
// This catches regressions the unit/integration layer cannot:
//   - React-Native-Web's useWindowDimensions not updating on resize
//   - makeStyles producing wrong maxWidth values
//   - The hook being called deep in sub-components (anti-pattern per ADR-0014)
//   - CSS custom-property resolution failures on the breakpoint tokens
//
// #177 adds a second class of assertion below (`measureButtonFillsParent*`): that
// `packages/ui/Button`'s container actually renders at `width: 100%` of its immediate
// parent — the DS's `.fk-btn { width: 100% }` contract (komponenten.css:12). This is
// NOT provable at the unit-test layer: `Button.test.tsx` runs on jsdom, which performs
// no layout, so `getBoundingClientRect()` is unconditionally zero there. This script,
// which already boots a real bundle in a real browser, is the only place in the repo
// that can answer "is it actually full width".
//
// Assumes the caller has already booted:
//   - The exported web bundle statically served on WEB_ORIGIN (see
//     cross-origin/static-server.mjs), built with EXPO_PUBLIC_API_BASE_URL pointing at
//     a real, reachable API origin.
//   - The real API behind that baked-in origin (Postgres migrated, guest sessions and
//     better-auth email/password sign-up working) — the maxWidth assertions below are
//     read-only and don't need it, but the #177 Button assertions drive a real guest
//     onboarding and a real account sign-up through the app, so the API must be live.
//
// Exits non-zero on the first failed assertion — merge gate, not a report.

import { collectBootMetrics, reportBootMetrics } from './boot-metrics.mjs'
import { chromium } from 'playwright-core'
import { waitForBucketHeadroom } from '../harness/rate-limit.mjs'

const WEB_ORIGIN = requireEnv('WEB_ORIGIN')
// #336 CI investigation (Salih) found the DOWNSTREAM half of this bucket's timing edge —
// banner-ds-qa.mjs unpaced, 429ing after this script's own faster CockpitScreen retry timing
// (below) shrank the gap between the two scripts' calls (fixed in 4b92346). This script is the
// UPSTREAM half of the same bucket and was never itself paced: `measureRegistrierungSuccess`'s
// loop below issues exactly 3 `/sign-up/email` calls (one per breakpoint). NOT hypothetical —
// confirmed directly against the real stack, twice, at this head: one real run landed the three
// calls ~9s apart (no internal collision, but no margin left either); a second real run, with the
// earlier CockpitScreen phase completing faster, needed this very pacer to wait 1.1s before the
// bp=s call and ~10.2s/10.1s before the bp=m/bp=l calls — i.e., without it, this script's OWN
// loop would have 429'd on its own third call, not just handed banner-ds-qa.mjs a hot bucket.
// This is the same "stayed slow enough, by luck, not by design" posture `visibility-refetch.mjs`'s
// own header names as what broke once already (#336's banner-ds-qa.mjs incident) — this script's
// own CockpitScreen LoadError/Empty flows share the exact query-retry defaults (#306/#307) that
// caused that earlier compression, so its own internal timing moves with the same lever. Paced
// here the same way as every other caller of this bucket in the job, rather than left as the one
// remaining unpaced one. Ticket 13 moved the pacer off the (removed) `RateLimit` table onto a
// client-side mirror (`../harness/rate-limit.mjs`) — no `DATABASE_URL` read here anymore.
const AUTH_BUCKET = { windowMs: 10_000, max: 3, shared: true } // better-auth's own built-in rule
function waitForRateLimit(config, label) {
  return waitForBucketHeadroom(config, label, 'breakpoint-layout')
}

// Breakpoint token values (must match @steuereule/tokens dist/theme.ts)
const BP = { s: 375, m: 768, l: 1280 }

// Expected maxWidth per breakpoint zone (must match screen makeStyles)
const EXPECTED_MAX_WIDTH = {
  s: 460,   // mobile/narrow layout
  m: 960,   // wide layout (m and l share the same wide container)
  l: 960,
}

// German copy the #177 flows below click/fill through (app boots in `de`, ADR-0006).
// Lifted straight from apps/mobile-web/src/i18n/resources.ts — if that copy drifts,
// these selectors go stale and this script fails loudly, which is the point: a screen
// flow this script depends on silently changing shape is exactly the kind of thing a
// merge gate should catch, not paper over with a resilient-but-wrong selector.
const COPY = {
  // Splash's tap-to-skip, `accessibilityLabel={tr('splash.skipLabel')}` — gates every
  // single assertion in this file (every flow starts by skipping it), so it goes
  // through `COPY` more than any other string here.
  splashSkip: 'Weiter zur App',
  guest: 'Als Gast ansehen',
  register: 'Neu hier? Konto anlegen',
  weiter: 'Weiter',
  firstNamePlaceholder: 'Kim',
  lastNamePlaceholder: 'Yilmaz',
  steuerIdPlaceholder: '12 345 678 901',
  steuerNrLater: 'Später nachtragen',
  cockpitRetry: 'Noch mal versuchen',
  cockpitEmptyHeading: 'Noch keine Angaben.',
  cockpitAnswerQuestions: 'Fragen beantworten',
  registrierungEmailPlaceholder: 'du@beispiel.de',
  registrierungPasswordPlaceholder: 'Mindestens 12 Zeichen',
  registrierungSubmit: 'Konto anlegen',
  registrierungSuccessCta: 'Bestätigt? Jetzt anmelden',
  // ADR-0045 (value-first funnel): a guest lands in the Minimal-Gate, then the Konto-Wand.
  job: 'Angestellt',
  nein: 'Nein',
  kinder: '2 oder mehr',
  familienstand: 'Ledig',
  kontoWandLater: 'Später, zum Cockpit',
}

function requireEnv(name) {
  const value = process.env[name]
  if (!value) {
    console.error(`::error::${name} is required.`)
    process.exit(1)
  }
  return value
}

function fail(message) {
  console.error(`::error::${message}`)
  process.exitCode = 1
  throw new Error(message)
}

/**
 * Navigate to a screen route, then measure the rendered maxWidth of the
 * screen container element (the ScrollView with screen/wideScreen style).
 */
async function measureScreenMaxWidth(page, route) {
  // App.tsx has no URL routing (a plain `Stage` state machine) — every route serves the
  // identical bundle and always boots to Splash, then Login. `route` is kept only as a
  // label for this assertion's own console/error messages, not a real navigation target.
  // `skipSplash` owns the navigation and the (guarded, racy-timer-safe) skip itself —
  // see its own comment; this used to inline a second, unguarded copy of that logic.
  await skipSplash(page)

  // The screen container is the top-level ScrollView/View — in React-Native-Web this
  // renders as a <div> with a maxWidth style. We query by the `data-testid` attribute
  // RNW itself produces on the DOM from each screen's `testID="screen-container"` prop.
  //
  // #201: until this ticket, every screen passed a literal `data-testid="screen-container"`
  // prop instead — react-native-web's `View`/`ScrollView` only forward a `testID` prop,
  // converting *that* to a real `data-testid` attribute internally
  // (`node_modules/react-native-web/dist/modules/forwardedProps/index.js`'s `defaultProps`
  // allowlists `testID`, not `data-testid`), so the caller's literal `data-testid` prop was
  // silently dropped by RNW's own prop filtering and never reached the DOM. This locator
  // never matched anything in any exported build, for as long as this file existed, and a
  // div-scan fallback that used to live here did 100% of the real work in its place —
  // invisible for exactly the ADR-0021 reason: the fallback made a broken primary selector
  // pass instead of fail.
  //
  // The fallback is deliberately NOT restored now that the eight screens' `testID` prop
  // reaches the DOM for real (all give this selector a genuine match): a fallback with no
  // caller left to need it is dead code, and a fallback that DOES still fire is worse — it
  // would mask exactly the class of regression this ticket exists to catch (someone
  // reverting `testID` back to `data-testid`, or a future RNW version changing what it
  // forwards) behind a still-green run, the same way it did here for months. Failing loudly
  // when the primary selector doesn't match is the point, not a gap to paper over.
  const container = page.locator('[data-testid="screen-container"]').first()
  if (!(await container.count())) {
    fail(`Screen container selector [data-testid="screen-container"] matched nothing at route ${route} — ` +
      `a screen is missing its \`testID="screen-container"\` prop, or react-native-web stopped forwarding it.`)
  }

  // A real DOM-shape fact, found only once the primary selector actually resolved to
  // something: RNW's `View` puts `style` directly on the one DOM node that also carries
  // `data-testid`, but `ScrollView` splits `style` (the scroll viewport) from
  // `contentContainerStyle` (the scrollable content) — and it's `contentContainerStyle`
  // that carries `maxWidth` on every screen here — onto TWO different nodes, with
  // `data-testid` landing on the outer one. So `getComputedStyle(container)` alone reads
  // `maxWidth: none` on every ScrollView-rooted screen even once the selector is correct.
  //
  // This is NOT the removed div-scan fallback come back under a new name — that scanned
  // the WHOLE document for ANY div with a constrained maxWidth, with no relationship to
  // whether the primary selector matched anything at all, which is exactly what let it
  // mask the selector being broken for months. This walks strictly the *children of the
  // element the primary selector just found*, only once that selector has already
  // resolved — it is the primary check reading the one place a `ScrollView`'s content
  // width honestly lives, not an alternate path that fires when the real one fails.
  const maxWidth = await container.evaluate((el) => {
    const ownMaxWidth = getComputedStyle(el).maxWidth
    if (ownMaxWidth !== 'none') return ownMaxWidth
    for (const child of el.children) {
      const childMaxWidth = getComputedStyle(child).maxWidth
      if (childMaxWidth !== 'none') return childMaxWidth
    }
    return 'none'
  })
  if (maxWidth === 'none') {
    fail(`Screen container [data-testid="screen-container"] (and its immediate children) has maxWidth 'none' at route ${route}`)
  }
  return Number.parseFloat(maxWidth)
}

/**
 * Test a single viewport width and verify the rendered maxWidth matches
 * the expected value for that breakpoint zone.
 */
async function assertMaxWidthAtViewport(page, viewportWidth, route, label) {
  await page.setViewportSize({ width: viewportWidth, height: 800 })

  // Allow React-Native-Web's useWindowDimensions to re-render after resize
  await page.waitForTimeout(300)

  const measured = await measureScreenMaxWidth(page, route)
  const expected = EXPECTED_MAX_WIDTH[label]

  if (Math.abs(measured - expected) > 1) {
    fail(
      `Viewport ${viewportWidth}px (bp=${label}): expected maxWidth=${expected}, got ${measured} at route ${route}`,
    )
  }
  console.log(
    `[breakpoint-layout] ✅ viewport=${viewportWidth}px bp=${label} route=${route} maxWidth=${measured}`,
  )
}

// ── #177: real-layout proof that Button's container fills its parent ──────────────
//
// Three flows, each driven through a fresh, isolated browser context (its own guest
// session / cookie jar — no state bleeds between breakpoints or between flows):
//
//   1. CockpitScreen `centerScreen` LoadError CTA (:90) — a genuine network failure
//      (the cockpit-summary request aborted, not a mocked response), reached via a
//      real guest sign-up + real onboarding completion.
//   2. CockpitScreen `emptyBlock` Empty-state CTA (:114) — the honest "no tax year
//      data yet" response a fresh guest genuinely gets, no interception needed.
//   3. RegistrierungScreen success-screen CTA (:115) — a real account sign-up, whose
//      call-site `width: '100%'` override this ticket removes as redundant.
//
// Each measures the CTA's own rendered width against its immediate DOM parent's
// rendered width — exactly the contract `width: 100%` establishes, independent of any
// hard-coded pixel constant.

async function measureButtonFillsParent(buttonLocator, label) {
  await buttonLocator.waitFor({ state: 'visible', timeout: 20_000 })
  const { buttonWidth, parentContentWidth } = await buttonLocator.evaluate((el) => {
    const parent = el.parentElement
    if (!(parent instanceof HTMLElement)) return { buttonWidth: el.getBoundingClientRect().width, parentContentWidth: Number.NaN }
    // `width: 100%` resolves against the parent's CONTENT box (padding excluded), not
    // its border box — comparing against `getBoundingClientRect()` on the parent would
    // wrongly fail on any padded parent. `centerScreen` (CockpitScreen LoadError) and
    // `successScreen` (RegistrierungScreen) both carry `paddingHorizontal`; `emptyBlock`
    // (CockpitScreen Empty) carries none (CockpitScreen.tsx:208 — `paddingVertical`
    // only), so the padding subtraction below is a no-op there — but the same code path
    // must handle both correctly, which is why it's computed rather than assumed.
    // `clientWidth` includes padding but excludes border, so subtract the parent's own
    // computed padding to get the actual box a `width: 100%` child fills.
    const style = getComputedStyle(parent)
    const paddingLeft = Number.parseFloat(style.paddingLeft) || 0
    const paddingRight = Number.parseFloat(style.paddingRight) || 0
    return {
      buttonWidth: el.getBoundingClientRect().width,
      parentContentWidth: parent.clientWidth - paddingLeft - paddingRight,
    }
  })
  if (!Number.isFinite(parentContentWidth)) {
    fail(`${label}: could not measure the button's parent element.`)
  }
  if (Math.abs(buttonWidth - parentContentWidth) > 1) {
    fail(
      `${label}: button width=${buttonWidth}px does not fill its parent's content width=${parentContentWidth}px — ` +
        `the DS's \`.fk-btn { width: 100% }\` contract (komponenten.css:12, #177) is not being honoured.`,
    )
  }
  console.log(`[breakpoint-layout] ✅ ${label} — button fills parent (${buttonWidth}px)`)
}

async function skipSplash(page) {
  await page.goto(WEB_ORIGIN, { waitUntil: 'networkidle' })

  // SplashScreen.tsx's own AUTO_ADVANCE_MS (2400ms) races the `networkidle` wait above,
  // which has no upper bound — on a slow/cold runner it can exceed 2.4s, at which point
  // Splash has already self-advanced and its tap-to-skip button is gone. A bare
  // `.click()` here would then wait Playwright's full default timeout for an element
  // that will never appear — a flake with nothing to do with the code under test.
  // Guarded by `count()` first: if Splash already advanced, there's nothing to skip.
  const splashSkip = page.getByRole('button', { name: COPY.splashSkip })
  if (await splashSkip.count()) {
    await splashSkip.click()
  }

  // A real wait, not a sleep (ADR-0004): block until LoginScreen (the only screen
  // Splash ever leads to, no URL routing) has actually mounted, rather than guessing a
  // fixed delay is enough. Waited on via this guest-CTA copy rather than
  // `[data-testid="screen-container"]` on principle, not necessity (#201 made that
  // selector real) — this wait's whole point is to assert LoginScreen specifically has
  // mounted, and every screen shares the same container testID, so the copy is the more
  // specific signal here regardless.
  await page.getByText(COPY.guest).waitFor({ state: 'visible', timeout: 10_000 })
}

async function continueAsGuestThroughOnboarding(page) {
  // ADR-0045 (value-first funnel): the guest no longer lands on Onboarding — the funnel is
  // Minimal-Gate (three answers) -> Konto-Wand -> "Später" -> Cockpit. The helper name stays
  // (its three call sites only need "a fresh guest session reaches the Cockpit"), but the
  // walk is the funnel's.
  await page.getByText(COPY.guest).click()

  // Minimal-Gate: job -> ausland -> kinder (the funnel's guest may answer Segment 1).
  await page.getByText(COPY.job, { exact: true }).waitFor({ state: 'visible', timeout: 10_000 })
  // The gate answers are clicked with `force: true`: this is a LAYOUT-measurement gate, not an
  // interaction-fidelity gate (the interaction logic is pinned by the jsdom suites). At the `m`/
  // `l` breakpoints Playwright's stability check has been observed to never settle (the harness
  // sets those viewports in two resize steps, and the shell re-lays out while the breakpoint hook
  // settles) — the buttons themselves are fine.
  // The Strom's basis page (ADR-0089) shows every question at once: each answer is picked by its
  // question's test id ("Nein" alone is ambiguous) and "Weiter" posts the page.
  const pick = (id, value) => page.locator(`[data-testid="interview-option-${id}-${value}"]`).click({ force: true })
  await pick('job', COPY.job)
  await pick('ausland', COPY.nein) // ausland: no gate
  await pick('kinder', COPY.kinder)
  await pick('familienstand', COPY.familienstand) // completes the Minimal-Gate (Familienstand, ADR-0054)
  await page.locator('[data-testid="strom-weiter"]').click({ force: true })

  // Konto-Wand — the honest next step for a guest; "Später" reaches the Cockpit.
  await page.getByText(COPY.kontoWandLater).waitFor({ state: 'visible', timeout: 10_000 })
  await page.getByText(COPY.kontoWandLater).click()
}

async function measureCockpitLoadError(browser, width, label) {
  const context = await browser.newContext({ viewport: { width, height: 900 } })
  try {
    const page = await context.newPage()
    // A genuine network failure, not a mocked response body: the browser actually
    // aborts the request, so TanStack Query's real retry/error path is what's under
    // test (same technique Musti/Salih used verifying #191 live).
    await page.route('**/v1/steuerjahre/*/cockpit*', (route) => route.abort())
    await skipSplash(page)
    await continueAsGuestThroughOnboarding(page)
    const retryButton = page.getByRole('button', { name: COPY.cockpitRetry })
    await measureButtonFillsParent(retryButton, `CockpitScreen LoadError CTA (bp=${label})`)
  } finally {
    await context.close()
  }
}

async function measureCockpitEmpty(browser, width, label) {
  const context = await browser.newContext({ viewport: { width, height: 900 } })
  try {
    const page = await context.newPage()
    await skipSplash(page)
    // ADR-0045: the guest lands in the Minimal-Gate; the Cockpit tab is reachable from there
    // WITHOUT answering (the tab bar stays visible) — that is the genuinely fresh, empty state.
    await page.getByText(COPY.guest).click()
    await page.getByText(COPY.job, { exact: true }).waitFor({ state: 'visible', timeout: 10_000 })
    await page.getByText('Cockpit', { exact: true }).click()
    // A fresh guest genuinely has no tax year yet — confirm the Empty state (not
    // Loaded, which would coincidentally pass the same width assertion for an
    // unrelated, already-correct call site and mask a real regression here).
    await page.getByText(COPY.cockpitEmptyHeading).waitFor({ state: 'visible', timeout: 20_000 })
    const primaryButton = page.getByRole('button', { name: COPY.cockpitAnswerQuestions })
    await measureButtonFillsParent(primaryButton, `CockpitScreen Empty CTA (bp=${label})`)
    await measureNavigationForm(page, primaryButton, width, label)
  } finally {
    await context.close()
  }
}

/**
 * Graphit beyond the phone: the tabs are a rail on the left edge (`app-seitennavigation`, full
 * height) — 84 px wide on the `m` breakpoint (icon over label), 240 px with the brand on `l` — and the
 * screen starts right of it. On `s` they stay the floating bar and no rail exists. Same roles at every
 * width, so `tab` still finds them.
 */
const RAIL_WIDTH = { m: 84, l: 240 }
async function measureNavigationForm(page, contentElement, width, label) {
  const rail = page.locator('[data-testid="app-seitennavigation"]')
  const tabs = await page.getByRole('tab').count()
  if (tabs !== 5) fail(`Navigation (bp=${label}): expected 5 tabs, found ${tabs}`)
  const notice = await page.getByRole('button', { name: /Du bist als Gast hier/ }).boundingBox({ timeout: 10_000 })
  if (!notice || notice.height < 44 || notice.x < (RAIL_WIDTH[label] ?? 0) || notice.x + notice.width > width + 1) {
    fail(`Navigation (bp=${label}): the guest sign-in must fit inside the content area, got ${JSON.stringify(notice)}`)
  }
  if (label === 's') {
    if ((await rail.count()) !== 0) fail(`Navigation (bp=s): the side rail must not exist on a phone`)
    console.log(`[breakpoint-layout] ✅ Navigation (bp=s) — floating bar, no rail`)
    return
  }
  const expected = RAIL_WIDTH[label]
  await rail.waitFor({ state: 'visible', timeout: 10_000 })
  const box = await rail.boundingBox()
  if (!box || Math.round(box.x) !== 0 || Math.round(box.width) !== expected || Math.round(box.height) !== 900) {
    fail(`Navigation (bp=${label}): expected the rail at x=0, ${expected} px wide, full height; got ${JSON.stringify(box)}`)
  }
  const content = await contentElement.boundingBox()
  if (!content || content.x < box.width) fail(`Navigation (bp=${label}): the screen must start right of the rail (x >= ${expected}); the CTA starts at ${content?.x}`)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  if (overflow > 0) fail(`Navigation (bp=${label}): the rail must not cause horizontal overflow at ${width}px; got ${overflow}px`)
  console.log(`[breakpoint-layout] ✅ Navigation (bp=${label}) — rail at the left edge (${expected}px), screen right of it, no overflow`)
}

/**
 * The sign-in screen says BETA as a mark beside the name (`beta-marke`) and nothing more: no notice
 * paragraph there (it stands written out where a decision follows: registration, profile, payment).
 */
async function measureLoginBetaMark(browser) {
  const context = await browser.newContext({ viewport: { width: BP.s, height: 900 } })
  try {
    const page = await context.newPage()
    await skipSplash(page)
    const mark = page.locator('[data-testid="beta-marke"]')
    await mark.waitFor({ state: 'visible', timeout: 10_000 })
    if ((await mark.innerText()).trim() !== 'BETA') fail(`Login beta mark: expected the word BETA, got "${await mark.innerText()}"`)
    if ((await page.locator('[data-testid="beta-hinweis"]').count()) !== 0) fail('Login beta mark: the sign-in screen must not carry the written-out notice')
    const name = await page.locator('[data-testid="login-splash"]').boundingBox()
    const box = await mark.boundingBox()
    if (!name || !box || box.x < name.x + name.width || Math.abs(box.y + box.height / 2 - (name.y + name.height / 2)) > name.height / 2) {
      fail(`Login beta mark: the mark must sit beside the name, on its line; name ${JSON.stringify(name)}, mark ${JSON.stringify(box)}`)
    }
    console.log('[breakpoint-layout] ✅ Login beta mark — BETA beside the name, no notice paragraph on sign-in')
  } finally {
    await context.close()
  }
}

async function measureRegistrierungSuccess(browser, width, label) {
  const context = await browser.newContext({ viewport: { width, height: 900 } })
  try {
    const page = await context.newPage()
    await skipSplash(page)
    await page.getByText(COPY.register).click()
    const email = `kaan-177-e2e-${label}-${Date.now()}@example.com`
    await page.getByPlaceholder(COPY.registrierungEmailPlaceholder).fill(email)
    await revealRegistration(page)
    await page.getByPlaceholder(COPY.registrierungPasswordPlaceholder).fill('a-fine-strong-password-1')
    await waitForRateLimit(AUTH_BUCKET, 'sign-up/email')
    await page.getByRole('button', { name: COPY.registrierungSubmit }).click()
    const cta = page.getByRole('button', { name: COPY.registrierungSuccessCta })
    // Pins RegistrierungScreen:115 — its own `width: '100%'` override is now removed
    // as redundant (Musti confirmed the box resolves identically; this is that proof).
    await measureButtonFillsParent(cta, `RegistrierungScreen success CTA (bp=${label})`)
  } finally {
    await context.close()
  }
}

async function main() {
  const browser = await chromium.launch({ headless: true })
  try {
    const page = await browser.newPage()

    const pageErrors = []
    page.on('pageerror', (error) => pageErrors.push(error.message))

    // Record startup and the first keyboard interaction before changing viewport.
    await collectBootMetrics(page)
    await page.goto(WEB_ORIGIN, { waitUntil: 'networkidle' })
    await page.keyboard.press('Tab')
    await page.getByTestId('login-register-link').waitFor({ state: 'visible' })
    await reportBootMetrics(page)
    if (pageErrors.length > 0) {
      fail(`Web bundle threw at boot: ${pageErrors.join('; ')}`)
    }
    console.log('[breakpoint-layout] web bundle booted cleanly')

    // ── Test each breakpoint zone ──────────────────────────────────────

    // Mobile (s): viewport at token boundary value
    await assertMaxWidthAtViewport(page, BP.s, '/', 's')

    // Just below m boundary — still "s"
    await assertMaxWidthAtViewport(page, BP.m - 1, '/', 's')

    // At m boundary — now "m" (wide)
    await assertMaxWidthAtViewport(page, BP.m, '/', 'm')

    // Between m and l — still "m"
    await assertMaxWidthAtViewport(page, 1024, '/', 'm')

    // Just below l boundary — still "m"
    await assertMaxWidthAtViewport(page, BP.l - 1, '/', 'm')

    // At l boundary — now "l"
    await assertMaxWidthAtViewport(page, BP.l, '/', 'l')

    // Above l — still "l"
    await assertMaxWidthAtViewport(page, 1920, '/', 'l')

    // This maxWidth block covers LoginScreen only today — App.tsx has no URL routing,
    // so `route` above is a label, not a real navigation target: every route boots to
    // the same Splash, then the same LoginScreen. A second assertion at a `/login`
    // "route" would silently remeasure that identical screen rather than add coverage
    // (`e2e/cross-origin/static-server.mjs`'s catch-all `index.html` fallback makes
    // that literal) — which is exactly the defect class this file is meant to catch,
    // not commit. Add more screens' maxWidth coverage here as their flows become
    // reachable from a fresh guest session (see `continueAsGuestThroughOnboarding`
    // below for the click-through pattern already available for that).

    // ── #177: Button fills its parent at every breakpoint — the mandatory real-
    // layout proof (Musti's refinement, F3/F4). Each of the three target CTAs is
    // checked at s/m/l, each in its own isolated browser context. ──────────────────
    await measureLoginBetaMark(browser)
    for (const [label, width] of Object.entries(BP)) {
      await measureCockpitLoadError(browser, width, label)
      await measureCockpitEmpty(browser, width, label)
      await measureRegistrierungSuccess(browser, width, label)
    }

    console.log('[breakpoint-layout] PASS — all breakpoint layout assertions succeeded.')
  } finally {
    await browser.close()
  }
}

main().catch((error) => {
  console.error('[breakpoint-layout] FAIL —', error?.message ?? error)
  process.exit(1)
})
