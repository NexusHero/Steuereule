// The deadline reminder reaches the inbox and its link opens the Bescheidprüfung (ADR-0118, ADR-0122).
//
// The one gate that follows a reminder all the way: a verified account switches the Einspruchsfrist reminder on, a
// Bescheid whose objection deadline ends in 7 (or, when that day is no working day, 1) days is entered, the operator
// command of the reminder run (`run-reminders.cli.js`, ADR-0118 amendment 2026-12-04) runs INSIDE the API container,
// the mail is read from the local inbox (Mailpit, over SMTP with TLS), and the link in it is opened by the signed-in
// account: the page that answers is the Bescheidprüfung of that year.
//
// Why it attaches to the production compose stack and not to a gate group: only that stack has an inbox. The other
// gate stacks log a mail's subject and keep no body, so the link would never be seen. Needs
//   docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build      (as prod-deploy/run.mjs)
// and API_ORIGIN, WEB_ORIGIN, DATABASE_URL in the environment; MAILPIT_ORIGIN defaults to http://localhost:8025.
import { launchBrowser, closeBrowser, newContextAtBreakpoint } from '../harness/browser.mjs'
import { startStack } from '../harness/stack.mjs'
import { fail } from '../harness/rate-limit.mjs'
import { browserLogin, call, createAccount } from '../harness/api-account.mjs'
import { inboxMessagesFor, linksIn } from '../harness/mailpit.mjs'
import { execInStack, lastJsonLine } from '../harness/stack-exec.mjs'
import { withPageSnapshot } from '../harness/failure-snapshot.mjs'

const TAG = 'reminder-mail'
const DAY_MS = 86_400_000
const REMINDER_OFFSETS = [7, 1]

const berlinDay = (date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(date)
const plusDays = (iso, days) => new Date(new Date(`${iso}T00:00:00Z`).getTime() + days * DAY_MS).toISOString().slice(0, 10)

/** Polls `read()` until it returns something other than `undefined`; fails with `message` at the deadline. */
async function pollFor(read, message, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const value = await read()
    if (value !== undefined) return value
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  return fail(message)
}

/**
 * Enters Bescheiddates from the API's own answer until the objection deadline it derives ends exactly `offset` days
 * from today: the rule (Bekanntgabe, working-day shift) stays the API's, this gate does not restate it.
 */
async function enterBescheidEndingIn(api, year, today, offset) {
  const target = plusDays(today, offset)
  for (let ago = 25; ago <= 45; ago += 1) {
    const date = plusDays(today, -ago)
    const bescheid = await call(api, 'PUT', `/v1/steuerjahre/${year}/bescheid/datum`, { date })
    if (bescheid.frist?.deadlineEnd === target) return { date, endsOn: target }
  }
  return null
}

async function main() {
  const { apiOrigin, webOrigin, sql } = await startStack()
  const year = new Date().getUTCFullYear() - 1
  const today = berlinDay(new Date())
  const { email, api } = await createAccount({ apiOrigin, webOrigin, sql, tag: TAG })

  await call(api, 'PUT', '/v1/erinnerungen/objection-deadline/email', { enabled: true })
  const settings = await call(api, 'GET', '/v1/erinnerungen')
  if (settings.settings.find((row) => row.kind === 'objection-deadline' && row.channel === 'email')?.enabled !== true) {
    fail('the Einspruchsfrist reminder must be on once the account switched it on')
  }

  let entered = null
  for (const offset of REMINDER_OFFSETS) {
    entered = await enterBescheidEndingIn(api, year, today, offset)
    if (entered) break
  }
  if (!entered) fail(`no Bescheiddatum gives an objection deadline 7 or 1 days from ${today}; the API's deadline rule changed?`)
  console.log(`[${TAG}] Bescheid of ${entered.date} entered: the objection deadline ends ${entered.endsOn}`)

  const run = execInStack('api', ['node', '--import', 'tsx', 'dist/reminders/run-reminders.cli.js'])
  if (run.status !== 0) fail(`the reminder run exited ${run.status} inside the api container: ${run.stderr.slice(0, 400)}`)
  const counts = lastJsonLine(run.stdout)
  if (!counts || counts.sent < 1 || counts.failed !== 0) fail(`the reminder run must send at least one mail and fail none, it printed ${run.stdout.slice(0, 300)}`)

  const reminder = await pollFor(
    async () => (await inboxMessagesFor(email)).find((message) => message.Subject.startsWith('Einspruchsfrist für deinen Steuerbescheid ')),
    `no Einspruchsfrist reminder for ${email} reached the inbox`,
  )
  if (!reminder.Subject.includes(String(year))) fail(`the reminder must name the tax year ${year}, its subject is „${reminder.Subject}“`)

  const link = linksIn(reminder.Text).find((url) => url.includes(`/app/steuerjahr/${year}/bescheid`))
  if (!link) fail(`the reminder carries no link to the Bescheidprüfung of ${year}: ${reminder.Text.slice(0, 300)}`)
  if (new URL(link).origin !== webOrigin) fail(`the link must lead to the web app at ${webOrigin}, it leads to ${link}`)
  if (!linksIn(reminder.Text).some((url) => url.includes('/erinnerungen/abmelden'))) fail('the reminder must carry its unsubscribe link')
  console.log(`[${TAG}] PASS - the run sent the reminder, it is in the inbox with its link and its unsubscribe link`)

  const browser = await launchBrowser()
  try {
    const context = await newContextAtBreakpoint(browser, 'l')
    const page = await context.newPage()
    await withPageSnapshot(page, TAG, async () => {
      await browserLogin(page, webOrigin, email, TAG)
      await page.goto(link, { waitUntil: 'networkidle' })
      await page.locator('[data-testid="bescheid-heading"]').waitFor({ state: 'visible', timeout: 20_000 })
      if (new URL(page.url()).pathname !== `/app/steuerjahr/${year}/bescheid`) fail(`the link must stay on the Bescheidprüfung, the browser is at ${page.url()}`)
    })
    console.log(`[${TAG}] PASS - the link of the mail opens the Bescheidprüfung of ${year}`)
  } finally {
    await closeBrowser(browser)
  }

  const again = execInStack('api', ['node', '--import', 'tsx', 'dist/reminders/run-reminders.cli.js'])
  const second = lastJsonLine(again.stdout)
  if (again.status !== 0 || !second || second.sent !== 0) fail(`a second run on the same day must send nothing, it printed ${again.stdout.slice(0, 300)}`)
  console.log(`[${TAG}] PASS - a second run the same day sends nothing (the delivery log holds the claim)`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
