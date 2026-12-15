import { YEAR_HISTORY_REPOSITORY } from '../../src/year-history/year-history.repository.js'
// Boots a real Nest + Fastify app — same guard, same ValidationPipe, same controller
// wiring as production — but with every Prisma-backed repository (Profile, TaxYear,
// AccountIdentity) and the PdfRenderer swapped for an in-memory/fake double, via
// light-my-request's `.inject()` so no real socket/DB/Chromium is needed. This is what
// test/profile.http.test.ts, test/cockpit.http.test.ts and test/account.http.test.ts
// drive to exercise the full HTTP contract (validation, guard-derived userId scoping,
// "persists nothing on 400") without a live Postgres, keeping it in the no-DB unit
// `test` job (ADR-0004).
import { UNLOCK_REPOSITORY } from '../../src/unlock/unlock.repository.js'
import { FakeUnlockRepository } from '../fakes/fake-unlock.repository.js'
import { STORE_INTENT_REPOSITORY } from '../../src/unlock/store-intent.repository.js'
import { STORE_VERIFIERS, FakeStoreVerifier } from '../../src/unlock/store-verifier.js'
import { FakeStoreIntentRepository } from '../fakes/fake-store-intent.repository.js'
import { todayIso } from '@steuereule/core'
import fastifyCookie from '@fastify/cookie'
import fastifyMultipart from '@fastify/multipart'
import { MULTIPART_LIMITS } from '../../src/common/multipart-limits.js'
import { ValidationPipe } from '@nestjs/common'
import { Test } from '@nestjs/testing'
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify'
import { AppModule } from '../../src/app.module.js'
import { ACCOUNT_IDENTITY_REPOSITORY } from '../../src/account/account-identity.repository.js'
import { TAX_DATA_EXPORT_REPOSITORY } from '../../src/account/tax-data-export.repository.js'
import { ADVISOR_REPOSITORY, InMemoryAdvisorRepository } from '../../src/advisor/advisor.repository.js'
import { PDF_RENDERER } from '../../src/account/export/pdf-renderer.js'
import { ASSESSMENT_REPOSITORY } from '../../src/assessment/assessment.repository.js'
import { FILING_VERSION_REPOSITORY } from '../../src/assessment/filing-version.repository.js'
import { SUBMISSION_REPOSITORY } from '../../src/submission/submission.repository.js'
import { AUDIT_REPOSITORY } from '../../src/audit/audit.repository.js'
import { BETTER_AUTH_BUNDLE, type BetterAuthBundle } from '../../src/auth/auth.tokens.js'
import { createResettableRateLimitStorage } from '../../src/auth/rate-limit-storage.js'
import { CHILD_REPOSITORY } from '../../src/children/child.repository.js'
import { validationExceptionFactory } from '../../src/common/validation-exception-factory.js'
import { COMMUTE_REPOSITORY } from '../../src/commute/commute.repository.js'
import { DATABASE_REACHABILITY_CHECK } from '../../src/health/health.service.js'
import { PARTNER_COUPLING_REPOSITORY } from '../../src/link/link.repository.js'
import { MASTER_DATA_REPOSITORY } from '../../src/master-data/master-data.repository.js'
import { OWL_CARD_DISMISSAL_REPOSITORY, OWL_SETTING_REPOSITORY } from '../../src/owl-mode/owl-mode.repository.js'
import { ACTIVE_TIME_REPOSITORY } from '../../src/active-time/active-time.repository.js'
import { ENCRYPTED_PRISMA } from '../../src/prisma/encrypted-prisma.provider.js'
import { PrismaService } from '../../src/prisma/prisma.service.js'
import { passThroughTransactionRunner, TRANSACTION_RUNNER } from '../../src/common/transaction-runner.js'
import { inProcessKeyedLock, KEYED_LOCK } from '../../src/common/keyed-lock.js'
import { PROFILE_REPOSITORY } from '../../src/profile/profile.repository.js'
import { TAX_YEAR_REPOSITORY } from '../../src/tax-year/tax-year.repository.js'
import { INTERVIEW_ANSWER_REPOSITORY } from '../../src/interview/interview-answer.repository.js'
import { WAGE_TAX_CERTIFICATE_REPOSITORY } from '../../src/lstb/lstb.repository.js'
import { PENSION_REPOSITORY } from '../../src/pension/pension.repository.js'
import { CAPITAL_REPOSITORY } from '../../src/capital/capital.repository.js'
import { RENTAL_REPOSITORY } from '../../src/rental/rental.repository.js'
import { PROVENANCE_REPOSITORY } from '../../src/marking/marking.repository.js'
import { FakeAccountIdentityRepository } from '../fakes/fake-account-identity.repository.js'
import { FakeAssessmentRepository } from '../fakes/fake-assessment.repository.js'
import { FakeAuditRepository } from '../fakes/fake-audit.repository.js'
import { FakeFilingVersionRepository } from '../fakes/fake-filing-version.repository.js'
import { FakeSubmissionRepository } from '../fakes/fake-submission.repository.js'
import { FakeChildRepository } from '../fakes/fake-child.repository.js'
import { FakeCommuteRepository } from '../fakes/fake-commute.repository.js'
import { FakeInterviewAnswerRepository } from '../fakes/fake-interview-answer.repository.js'
import { FakeLinkRepository } from '../fakes/fake-link.repository.js'
import { FakeCapitalRepository } from '../fakes/fake-capital.repository.js'
import { FakePrepaymentNoticeRepository } from '../fakes/fake-prepayment-notice.repository.js'
import { PREPAYMENT_NOTICE_REPOSITORY } from '../../src/prepayment/prepayment-notice.repository.js'
import { PREPAYMENT_CLOCK } from '../../src/prepayment/prepayment.service.js'
import { FakeLstbRepository } from '../fakes/fake-lstb.repository.js'
import { FakeMasterDataRepository } from '../fakes/fake-master-data.repository.js'
import { FakeOwlCardDismissalRepository, FakeOwlSettingRepository } from '../fakes/fake-owl-mode.repository.js'
import { FakeActiveTimeRepository } from '../fakes/fake-active-time.repository.js'
import { FakePersonalDataConsentRepository } from '../fakes/fake-personal-data-consent.repository.js'
import { FakeReminderRepository } from '../fakes/fake-reminder.repository.js'
import { REMINDER_REPOSITORY } from '../../src/reminders/reminder.repository.js'
import { PUSH_DEVICE_REPOSITORY } from '../../src/reminders/push-device.repository.js'
import { WEB_PUSH_SUBSCRIPTION_REPOSITORY } from '../../src/reminders/web-push-subscription.repository.js'
import { WEB_PUSH_TRANSPORT } from '../../src/reminders/web-push-transport.js'
import { FakePushDeviceRepository, FakeWebPushSubscriptionRepository } from '../fakes/fake-push.repositories.js'
import { PREFILL_REPOSITORY } from '../../src/prefill/prefill.repository.js'
import { PREFILL_SOURCE, type PrefillSource } from '../../src/prefill/prefill-source.js'
import { UnavailablePrefillSource } from '../../src/prefill/unavailable-prefill-source.js'
import { FakePrefillRepository } from '../fakes/fake-prefill.repository.js'
import { PERSONAL_DATA_CONSENT_REPOSITORY } from '../../src/owl-mode/personal-data-consent.repository.js'
import { FakePdfRenderer } from '../fakes/fake-pdf-renderer.js'
import { FakeTaxDataExportRepository } from '../fakes/fake-tax-data-export.repository.js'
import { FakeProfileRepository } from '../fakes/fake-profile.repository.js'
import { FakePensionRepository } from '../fakes/fake-pension.repository.js'
import { FakeTaxYearRepository } from '../fakes/fake-tax-year.repository.js'
import { FakeMarkingRepository } from '../fakes/fake-marking.repository.js'
import { FakeRentalRepository } from '../fakes/fake-rental.repository.js'
import { FakeChSalaryCertificateRepository } from '../fakes/fake-ch-salary-certificate.repository.js'
import { CROSS_BORDER_SALARY_STATEMENT_REPOSITORY } from '../../src/ch-salary-certificate/ch-salary-certificate.repository.js'
import { RECEIPT_REPOSITORY } from '../../src/receipt/receipt.repository.js'
import { STORAGE_PORT } from '../../src/storage/storage.port.js'
import { MALWARE_SCANNER } from '../../src/malware-scan/malware-scanner.js'
import { USER_KEY_STORE } from '../../src/keystore/user-key-store.js'
import { FakeReceiptRepository } from '../fakes/fake-receipt.repository.js'
import { InMemoryStorageAdapter } from '../fakes/in-memory-storage.adapter.js'
import { FakeMalwareScanner } from '../fakes/fake-malware-scanner.js'

export async function buildTestApp(options?: {
  /** Overrides the default always-succeeding DATABASE_REACHABILITY_CHECK stub — the one
   * seam a caller needs to exercise `/v1/health/ready`'s failure branch (#279). */
  databaseReachabilityCheck?: () => Promise<void>
  /**
   * Maps `better-auth.session_token` cookie values to authenticated userIds for `@RequiresAccount()` tests.
   * A plain string is a verified account; pass `{ userId, emailVerified: false }` to exercise the
   * `@RequiresVerifiedEmail()` gate (ADR-0103) with an unverified one. An account has the second factor
   * (ADR-0117) unless `twoFactorEnabled: false` says otherwise; `providers` are its sign-in methods
   * (default: a password).
   */
  /** The Belegabruf's source (ADR-0121); unavailable unless a test hands one in. */
  prefillSource?: PrefillSource
  /** The web-push transport of the app; without one the channel is off (null), as unconfigured. */
  /** Replaces the Prisma unlock repository; only the in-app-purchase tests need unlock rows. */
  unlockRepository?: import('../../src/unlock/unlock.repository.js').UnlockRepository
  webPushTransport?: import('../../src/reminders/web-push-transport.js').WebPushTransport
  sessionsByToken?: Readonly<Record<string, string | { userId: string; emailVerified?: boolean; twoFactorEnabled?: boolean; providers?: readonly string[] }>>
  /** The day the prepayment proposal (ADR-0119) takes as today, so its open due dates do not move with the calendar. */
  prepaymentToday?: string
}): Promise<{
  app: NestFastifyApplication
  repository: FakeProfileRepository
  taxYearRepository: FakeTaxYearRepository
  lstbRepository: FakeLstbRepository
  receiptRepository: FakeReceiptRepository
  advisorRepository: InMemoryAdvisorRepository
  storageAdapter: InMemoryStorageAdapter
  /** Clean unless a test says otherwise; the real clamd answers in the integration tier (ADR-0124). */
  malwareScanner: FakeMalwareScanner
  interviewRepository: FakeInterviewAnswerRepository
  accountIdentityRepository: FakeAccountIdentityRepository
  pdfRenderer: FakePdfRenderer
  auditRepository: FakeAuditRepository
  taxDataExportRepository: FakeTaxDataExportRepository
  assessmentRepository: FakeAssessmentRepository
  filingVersionRepository: FakeFilingVersionRepository
  submissionRepository: FakeSubmissionRepository
  commuteRepository: FakeCommuteRepository
  masterDataRepository: FakeMasterDataRepository
}> {
  const repository = new FakeProfileRepository()
  const taxYearRepository = new FakeTaxYearRepository()
  const lstbRepository = new FakeLstbRepository()
  const receiptRepository = new FakeReceiptRepository()
  const advisorRepository = new InMemoryAdvisorRepository()
  const storageAdapter = new InMemoryStorageAdapter()
  const malwareScanner = new FakeMalwareScanner()
  const interviewRepository = new FakeInterviewAnswerRepository()
  const markingRepository = new FakeMarkingRepository()
  const pensionRepository = new FakePensionRepository()
  const capitalRepository = new FakeCapitalRepository()
  const rentalRepository = new FakeRentalRepository()
  const chSalaryCertificateRepository = new FakeChSalaryCertificateRepository()
  const linkRepository = new FakeLinkRepository()
  const masterDataRepository = new FakeMasterDataRepository()
  const assessmentRepository = new FakeAssessmentRepository()
  const childRepository = new FakeChildRepository()
  const commuteRepository = new FakeCommuteRepository()
  const owlSettingRepository = new FakeOwlSettingRepository()
  const activeTimeRepository = new FakeActiveTimeRepository()
  const owlCardDismissalRepository = new FakeOwlCardDismissalRepository()
  const personalDataConsentRepository = new FakePersonalDataConsentRepository()
  const reminderRepository = new FakeReminderRepository()
  const accountIdentityRepository = new FakeAccountIdentityRepository()
  const pdfRenderer = new FakePdfRenderer()
  const taxDataExportRepository = new FakeTaxDataExportRepository()
  const auditRepository = new FakeAuditRepository()
  const filingVersionRepository = new FakeFilingVersionRepository()
  const submissionRepository = new FakeSubmissionRepository(filingVersionRepository, auditRepository)

  // Nest instantiates every provider registered on a module it constructs — including
  // PrismaService — regardless of whether anything in *this* test's request path ends up
  // injecting it. ProfileModule always registers PrismaService (via PrismaModule), so
  // without this override `new PrismaClient()` still runs here even though
  // PROFILE_REPOSITORY is swapped for the fake. That requires the generated Prisma client
  // to exist and reaches toward a real DB driver — exactly what a fake-repository HTTP
  // test must never depend on (ADR-0004). Overriding it with an inert stub keeps this
  // test genuinely Prisma-free.
  //
  // ENCRYPTED_PRISMA is the same story one layer up: it's a top-level provider in
  // PrismaModule (built by calling `.$extends()` on PrismaService), so it's eagerly
  // instantiated too — overridden with an inert stub for the same reason. Nothing in
  // this fake-repository test path ever reads it (PrismaProfileRepository and
  // PrismaTaxYearRepository, its only consumers, are themselves swapped out by the
  // PROFILE_REPOSITORY/TAX_YEAR_REPOSITORY overrides below).
  //
  // AUDIT_REPOSITORY is overridden with an in-memory fake (mirroring PROFILE_REPOSITORY)
  // rather than an inert stub, because ProfileService genuinely calls AuditService on
  // every successful GET — a real dependency of the code path under test, not a
  // Prisma-connection detail to merely stub out.
  //
  // ACCOUNT_IDENTITY_REPOSITORY/PDF_RENDERER are overridden the same way, for the same
  // reason PROFILE_REPOSITORY is: PrismaAccountIdentityRepository would otherwise try
  // a real (stubbed-to-{}) PrismaService query, and — the load-bearing one —
  // PlaywrightPdfRenderer's onModuleInit() would launch a real headless Chromium on
  // every test using this harness, even ones with nothing to do with export/PDF. The
  // no-DB unit job (ADR-0004) must never need a live database *or* a live browser;
  // PlaywrightPdfRenderer gets its own dedicated test (pdf-renderer.playwright.test.ts).
  //
  // DATABASE_REACHABILITY_CHECK (#279) is overridden to an always-succeeding stub for
  // the same reason: HealthModule's real provider (`createPooledDatabaseReachabilityCheck`,
  // #338 F1) queries through the app's own `PrismaService` — nothing this no-DB harness's
  // callers may assume, and PrismaService is itself already stubbed to `{}` above. A test
  // that wants the FAILURE branch of `/v1/health/ready` overrides this again, per-test, on
  // top of this default (see health.controller.test.ts).
  const builder = Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PROFILE_REPOSITORY)
    .useValue(repository)
    // Receipt drafts now ask the history reader for filing status. This no-DB
    // fixture has no submitted years. Never let it fall through to Prisma.
    .overrideProvider(YEAR_HISTORY_REPOSITORY)
    .useValue({ filingRecord: async () => ({ status: null }), yearsOf: async () => [] })
    .overrideProvider(TAX_YEAR_REPOSITORY)
    .useValue(taxYearRepository)
    .overrideProvider(WAGE_TAX_CERTIFICATE_REPOSITORY)
    .useValue(lstbRepository)
    .overrideProvider(RECEIPT_REPOSITORY)
    .useValue(receiptRepository)
    .overrideProvider(ADVISOR_REPOSITORY)
    .useValue(advisorRepository)
    .overrideProvider(STORAGE_PORT)
    .useValue(storageAdapter)
    .overrideProvider(MALWARE_SCANNER)
    .useValue(malwareScanner)
    .overrideProvider(USER_KEY_STORE)
    .useValue(storageAdapter.keys)
    .overrideProvider(INTERVIEW_ANSWER_REPOSITORY)
    .useValue(interviewRepository)
    .overrideProvider(PROVENANCE_REPOSITORY)
    .useValue(markingRepository)
    .overrideProvider(PENSION_REPOSITORY)
    .useValue(pensionRepository)
    .overrideProvider(CAPITAL_REPOSITORY)
    .useValue(capitalRepository)
    .overrideProvider(PREPAYMENT_NOTICE_REPOSITORY)
    .useValue(new FakePrepaymentNoticeRepository())
    .overrideProvider(PREPAYMENT_CLOCK)
    .useValue(options?.prepaymentToday === undefined ? todayIso : () => options.prepaymentToday!)
    .overrideProvider(RENTAL_REPOSITORY)
    .useValue(rentalRepository)
    .overrideProvider(CROSS_BORDER_SALARY_STATEMENT_REPOSITORY)
    .useValue(chSalaryCertificateRepository)
    .overrideProvider(PARTNER_COUPLING_REPOSITORY)
    .useValue(linkRepository)
    .overrideProvider(MASTER_DATA_REPOSITORY)
    .useValue(masterDataRepository)
    .overrideProvider(ASSESSMENT_REPOSITORY)
    .useValue(assessmentRepository)
    .overrideProvider(FILING_VERSION_REPOSITORY)
    .useValue(filingVersionRepository)
    .overrideProvider(SUBMISSION_REPOSITORY)
    .useValue(submissionRepository)
    .overrideProvider(CHILD_REPOSITORY)
    .useValue(childRepository)
    .overrideProvider(COMMUTE_REPOSITORY)
    .useValue(commuteRepository)
    .overrideProvider(OWL_SETTING_REPOSITORY)
    .useValue(owlSettingRepository)
    .overrideProvider(ACTIVE_TIME_REPOSITORY)
    .useValue(activeTimeRepository)
    .overrideProvider(OWL_CARD_DISMISSAL_REPOSITORY)
    .useValue(owlCardDismissalRepository)
    .overrideProvider(PERSONAL_DATA_CONSENT_REPOSITORY)
    .useValue(personalDataConsentRepository)
    .overrideProvider(REMINDER_REPOSITORY)
    .useValue(reminderRepository)
    .overrideProvider(PUSH_DEVICE_REPOSITORY)
    .useValue(new FakePushDeviceRepository())
    .overrideProvider(WEB_PUSH_SUBSCRIPTION_REPOSITORY)
    .useValue(new FakeWebPushSubscriptionRepository())
    .overrideProvider(UNLOCK_REPOSITORY)
    .useValue(options?.unlockRepository ?? new FakeUnlockRepository())
    .overrideProvider(STORE_INTENT_REPOSITORY)
    .useValue(new FakeStoreIntentRepository())
    .overrideProvider(STORE_VERIFIERS)
    .useValue({ ios: new FakeStoreVerifier('ios'), android: new FakeStoreVerifier('android') })
    .overrideProvider(WEB_PUSH_TRANSPORT)
    .useValue(options?.webPushTransport ?? null)
    .overrideProvider(PREFILL_REPOSITORY)
    .useValue(new FakePrefillRepository())
    .overrideProvider(PREFILL_SOURCE)
    .useValue(options?.prefillSource ?? new UnavailablePrefillSource())
    .overrideProvider(ACCOUNT_IDENTITY_REPOSITORY)
    .useValue(accountIdentityRepository)
    .overrideProvider(PDF_RENDERER)
    .useValue(pdfRenderer)
    .overrideProvider(TAX_DATA_EXPORT_REPOSITORY)
    .useValue(taxDataExportRepository)
    .overrideProvider(AUDIT_REPOSITORY)
    .useValue(auditRepository)
    .overrideProvider(TRANSACTION_RUNNER)
    .useValue(passThroughTransactionRunner)
    // The in-memory repositories have no transaction to join; a user write still runs one at a time per account.
    .overrideProvider(KEYED_LOCK)
    .useValue(inProcessKeyedLock())
    .overrideProvider(PrismaService)
    .useValue({})
    .overrideProvider(ENCRYPTED_PRISMA)
    .useValue({})
    .overrideProvider(DATABASE_REACHABILITY_CHECK)
    .useValue(options?.databaseReachabilityCheck ?? (async () => {}))

  if (options?.sessionsByToken) {
    const sessions = options.sessionsByToken
    const sessionBundle: BetterAuthBundle = {
      sessionCookieName: 'better-auth.session_token',
      enabledSocialProviders: [],
      rateLimitStorage: createResettableRateLimitStorage(),
      auth: {
        $context: Promise.resolve({
          internalAdapter: {
            findAccounts: async (userId: string) => {
              const entry = Object.values(sessions).find((candidate) => typeof candidate !== 'string' && candidate.userId === userId)
              const providers = typeof entry === 'object' ? entry.providers ?? ['credential'] : ['credential']
              return providers.map((providerId) => ({ providerId }))
            },
            findUserById: async (userId: string) => {
              const entry = Object.values(sessions).find((candidate) => typeof candidate !== 'string' && candidate.userId === userId)
              return { twoFactorEnabled: typeof entry === 'object' ? entry.twoFactorEnabled ?? true : true }
            },
          },
        }),
        api: {
          getSession: async ({ headers }: { headers: Headers }) => {
            const rawCookie = headers.get('cookie') ?? ''
            for (const part of rawCookie.split(';')) {
              const trimmed = part.trim()
              if (trimmed.startsWith('better-auth.session_token=')) {
                const token = decodeURIComponent(trimmed.slice('better-auth.session_token='.length))
                const entry = sessions[token]
                if (entry) {
                  const userId = typeof entry === 'string' ? entry : entry.userId
                  const emailVerified = typeof entry === 'string' ? true : entry.emailVerified ?? true
                  const twoFactorEnabled = typeof entry === 'string' ? true : entry.twoFactorEnabled ?? true
                  // A session that has just signed in: fresh for the step-up rule, inside the absolute cap.
                  return { user: { id: userId, emailVerified, twoFactorEnabled }, session: { id: `sess-${token}`, createdAt: new Date() } }
                }
              }
            }
            return null
          },
        },
      } as unknown as BetterAuthBundle['auth'],
    }
    builder.overrideProvider(BETTER_AUTH_BUNDLE).useValue(sessionBundle)
  }

  const moduleRef = await builder.compile()

  const app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), {
    logger: false,
    // As in main.ts: the store and payment notifications are authenticated over their raw bytes.
    rawBody: true,
  })

  await app.register(fastifyCookie)
  await app.register(fastifyMultipart, { limits: MULTIPART_LIMITS })
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      exceptionFactory: validationExceptionFactory,
    }),
  )

  await app.init()
  await app.getHttpAdapter().getInstance().ready()

  return {
    app,
    malwareScanner,
    repository,
    taxYearRepository,
    lstbRepository,
    receiptRepository,
    advisorRepository,
    storageAdapter,
    interviewRepository,
    accountIdentityRepository,
    pdfRenderer,
    auditRepository,
    taxDataExportRepository,
    assessmentRepository,
    filingVersionRepository,
    submissionRepository,
    commuteRepository,
    masterDataRepository,
  }
}

/** Pulls the `name=value` pair out of a Set-Cookie response header, for reuse on the next request. */
export function extractSessionCookie(setCookieHeader: string | string[] | undefined): string | undefined {
  const raw = Array.isArray(setCookieHeader) ? setCookieHeader[0] : setCookieHeader
  return raw?.split(';')[0]
}
