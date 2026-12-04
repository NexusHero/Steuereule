// The lock for the boundary between a guest and an account (ADR-0045, value-first funnel):
//
//   A route answers a guest only when it is listed here with the reason. Every other route carries
//   `RequiresAccountGuard`, on the handler or on its controller.
//
// The step-up, the throttle and the user-write marking each have a test of this kind; the account boundary had
// none, so a `@RequiresAccount()` taken off a handler failed nothing (test audit 2026-12-02). A new route fails
// this test until it is decided.
import type { NestFastifyApplication } from '@nestjs/platform-fastify'
import { RequestMethod } from '@nestjs/common'
import { GUARDS_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants'
import { ModulesContainer } from '@nestjs/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { RequiresAccountGuard } from '../src/auth/requires-account.guard.js'
import { buildTestApp } from './support/build-test-app.js'

process.env.GUEST_SESSION_SECRET = 'account-boundary-route-classification-secret'

/** Controllers all of whose routes answer without an account, with the reason. */
const OPEN_CONTROLLERS: Readonly<Record<string, string>> = {
  AuthCapabilitiesController: 'Static: which sign-in methods the deployment offers, read by the login page.',
  CapabilitiesController: 'Static feature flags, read before anyone is signed in.',
  HealthController: 'Probes of the platform.',
  OAuthDiscoveryController: 'Static OAuth metadata (RFC 8414, RFC 9728), read by an assistant before it has a token.',
  McpController: 'Answers an assistant token only: each handler refuses a request without one with 401 and the pointer to the sign-in (ADR-0052); a guest or a browser session gets nothing.',
  ProfileController: 'The profile of the caller, guest or account (ADR-0045): a guest fills it before signing up and it moves into the account.',
  ReceiptController: 'The receipts of the caller, guest or account (ADR-0045); a guest’s uploads are bounded per address and day (ADR-0109).',
  DeadlinesController: 'Statutory dates computed from the year, no user data.',
  ReminderRunController: 'Called by Cloud Scheduler, authenticated by the OIDC token of its service account (ADR-0118 §8); answers 404 when not configured.',
  ReminderUnsubscribeController: 'The one-click unsubscribe from a reminder e-mail (ADR-0118 §7, RFC 8058): authenticated by the signed token, it only turns a reminder off; bounded per address.',
}

/** Single routes that answer without an account, with the reason. */
const OPEN_ROUTES: Readonly<Record<string, string>> = {
  'WebPushSubscriptionsController.publicKey': 'The VAPID public key a browser subscribes with: public by design (RFC 8292), no identity, no guest made.',
  'AccountDeletionController.deleteAccount': 'FreshAuthChecker.assertFreshAuth needs the session of an account; a guest has none and is refused there.',
  'AccountExportController.exportAccount': 'Says 404 to a guest itself, before the step-up a guest could not pass: there is no account to export.',
  'AccountVerificationController.verification': 'Says 404 to a guest itself: there is no account to confirm.',
  'AddressController.search': 'Street search for the address field a guest fills too; it reads nothing of an account and is throttled.',
  'AssistantsController.getClientInfo': 'The public name of an OAuth client for the consent page, read before sign-in (H2-17): bounded per address, no echo.',
  'CockpitController.getCockpitSummary': 'The year of the caller, guest or account: the value-first funnel shows a guest the cockpit (ADR-0045).',
  'InterviewController.getInterview': 'The answers of the caller, guest or account (ADR-0045).',
  'InterviewController.postAnswer': 'A guest answers the Minimal-Gate; the service refuses a guest every other catalogue entry (ADR-0045).',
  'FilingTypeComparisonController.getComparison': 'Computed from the caller’s own year and the query, guest or account.',
  'DeviceController.requestCode': 'The device that wants to be signed in has no session yet (ADR-0024); it gets a code, no session.',
  'DeviceController.getPending': 'better-auth’s device verification reads the session of the claiming phone itself and refuses without one.',
  'DeviceController.approve': 'Carries the step-up, which needs the session of an account and refuses anything else with 401.',
  'DeviceController.exchangeToken': 'Authenticated by an approved device code; the device has no session until this answers (ADR-0024).',
  'PrintoutController.template': 'The empty official form of a year, the same file for everyone and a public route (no guest is created); the name is checked against the list of forms.',
  'UnlockController.webhook': 'Called by Stripe and authenticated by the signature of the event.',
  'UnlockController.appleNotifications': 'Called by the App Store and authenticated by the Apple-signed payload (chain to the pinned Apple root).',
  'UnlockController.googleNotifications': 'Called by Google Pub/Sub and authenticated by its OIDC token (the same check as the scheduler).',
}

interface Route {
  readonly key: string
  readonly controller: string
  readonly route: string
  readonly accountOnly: boolean
}

describe('the account boundary decides every route', () => {
  let app: NestFastifyApplication
  const routes: Route[] = []

  beforeAll(async () => {
    app = (await buildTestApp({ sessionsByToken: {} })).app
    for (const module of app.get(ModulesContainer).values()) {
      for (const wrapper of module.controllers.values()) {
        const controller = wrapper.metatype as unknown as { name: string; prototype: object }
        const onController = ((Reflect.getMetadata(GUARDS_METADATA, controller) as unknown[] | undefined) ?? []).includes(RequiresAccountGuard)
        for (const handler of Object.getOwnPropertyNames(controller.prototype)) {
          const fn: unknown = Object.getOwnPropertyDescriptor(controller.prototype, handler)?.value
          if (typeof fn !== 'function') continue
          const method = Reflect.getMetadata(METHOD_METADATA, fn) as RequestMethod | undefined
          if (method === undefined) continue
          const onHandler = ((Reflect.getMetadata(GUARDS_METADATA, fn) as unknown[] | undefined) ?? []).includes(RequiresAccountGuard)
          routes.push({
            key: `${controller.name}.${handler}`,
            controller: controller.name,
            route: `${RequestMethod[method]} ${String(Reflect.getMetadata(PATH_METADATA, controller))}/${String(Reflect.getMetadata(PATH_METADATA, fn))}`,
            accountOnly: onController || onHandler,
          })
        }
      }
    }
  })

  afterAll(async () => {
    await app.close()
  })

  const open = (r: Route) => OPEN_CONTROLLERS[r.controller] !== undefined || OPEN_ROUTES[r.key] !== undefined

  it('finds the routes of the app', () => {
    expect(routes.length).toBeGreaterThan(180)
  })

  it('every route needs an account or is listed as open with a reason', () => {
    expect(routes.filter((r) => !r.accountOnly && !open(r)).map((r) => `${r.key} (${r.route})`)).toEqual([])
  })

  it('no route listed as open needs an account after all (the table would then be wrong)', () => {
    expect(routes.filter((r) => r.accountOnly && open(r)).map((r) => r.key)).toEqual([])
  })

  it('names no route or controller that no longer exists', () => {
    const keys = new Set(routes.map((r) => r.key))
    const controllers = new Set(routes.map((r) => r.controller))
    expect([...Object.keys(OPEN_CONTROLLERS).filter((name) => !controllers.has(name)), ...Object.keys(OPEN_ROUTES).filter((key) => !keys.has(key))]).toEqual([])
  })
})
