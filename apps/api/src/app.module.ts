import { PrismaModule } from './prisma/prisma.module.js'
import { TaxMoneyInterceptor } from './common/tax-money.interceptor.js'
import { CaseRevisionInterceptor } from './common/case-revision.interceptor.js'
import { Module } from '@nestjs/common'
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core'
import { DatabaseIdentityInterceptor } from './auth/database-identity.interceptor.js'
import { ThrottlerModule } from '@nestjs/throttler'
import { AccountModule } from './account/account.module.js'
import { AssistantsModule } from './assistenten/assistenten.module.js'
import { PrintoutModule } from './printout/printout.module.js'
import { NoticeRetrievalModule } from './notice-retrieval/notice-retrieval.module.js'
import { ReturnTransmissionModule } from './return-transmission/return-transmission.module.js'
import { AuthModule } from './auth/auth.module.js'
import { ReceiptModule } from './receipt/receipt.module.js'
import { LstbScanModule } from './lstb-scan/lstb-scan.module.js'
import { ChCertificateScanModule } from './ch-certificate-scan/ch-certificate-scan.module.js'
import { AssessmentScanModule } from './assessment-scan/assessment-scan.module.js'
import { TaxDocumentScanModule } from './tax-document-scan/tax-document-scan.module.js'
import { YearHistoryModule } from './year-history/year-history.module.js'
import { YearHistoryPortsModule } from './year-history/year-history-ports.module.js'
import { SubmissionModule } from './submission/submission.module.js'
import { AssessmentModule } from './assessment/assessment.module.js'
import { UnlockModule } from './unlock/unlock.module.js'
import { DeadlinesModule } from './deadlines/deadlines.module.js'
import { TakeoverModule } from './takeover/takeover.module.js'
import { WageTaxAllowanceModule } from './wage-tax-allowance/wage-tax-allowance.module.js'
import { ConfirmationModule } from './confirmation/confirmation.module.js'
import { ChSalaryCertificateModule } from './ch-salary-certificate/ch-salary-certificate.module.js'
import { CockpitModule } from './cockpit/cockpit.module.js'
import { AddressModule } from './address/address.module.js'
import { DeviceModule } from './device/device.module.js'
import { HealthModule } from './health/health.module.js'
import { CapabilitiesModule } from './capabilities/capabilities.module.js'
import { InterviewModule } from './interview/interview.module.js'
import { CapitalModule } from './capital/capital.module.js'
import { PrepaymentModule } from './prepayment/prepayment.module.js'
import { CommuteModule } from './commute/commute.module.js'
import { TaxEstimateModule } from './tax-estimate/tax-estimate.module.js'
import { TaxEstimatePortsModule } from './tax-estimate/tax-estimate-ports.module.js'
import { LstbModule } from './lstb/lstb.module.js'
import { ProfileModule } from './profile/profile.module.js'
import { PensionModule } from './pension/pension.module.js'
import { MasterDataModule } from './master-data/master-data.module.js'
import { FilingTypeComparisonModule } from './filing-type-comparison/filing-type-comparison.module.js'
import { TaxClassComparisonModule } from './tax-class-comparison/tax-class-comparison.module.js'
import { RentalModule } from './rental/rental.module.js'
import { BusinessModule } from './business/business.module.js'
import { BusinessReceiptModule } from './business/business-receipt.module.js'
import { ChildrenModule } from './children/children.module.js'
import { LinkModule } from './link/link.module.js'
import { HouseholdModule } from './household/household.module.js'
import { OwlModeModule } from './owl-mode/owl-mode.module.js'
import { ActiveTimeModule } from './active-time/active-time.module.js'
import { RemindersModule } from './reminders/reminders.module.js'
import { PrefillModule } from './prefill/prefill.module.js'
import { SpeechModule } from './speech/speech.module.js'
import { AdvisorModule } from './advisor/advisor.module.js'
import { AdvisorPortsModule } from './advisor/advisor-ports.module.js'
import { McpModule } from './mcp/mcp.module.js'
import { BETTER_AUTH_BUNDLE, type BetterAuthBundle } from './auth/auth.tokens.js'
import { SharedThrottlerStorage } from './rate-limit/shared-throttler-storage.js'
import { UnexpectedErrorFilter } from './common/unexpected-error.filter.js'
import { DomainErrorFilter } from './common/domain-error.filter.js'
import { YearPreviewModule } from './year-preview/year-preview.module.js'
import { YearPreviewPortsModule } from './year-preview/year-preview-ports.module.js'

@Module({
  imports: [
    PrismaModule,
    // The counters live on the shared rate-limit storage, so a limit holds across Cloud Run instances (ADR-0109).
    ThrottlerModule.forRootAsync({
      inject: [BETTER_AUTH_BUNDLE],
      useFactory: (bundle: BetterAuthBundle) => ({
        throttlers: [{ name: 'default', ttl: 60_000, limit: 10 }],
        storage: new SharedThrottlerStorage(bundle.rateLimitStorage),
      }),
    }),
    AuthModule,
    ProfileModule,
    CockpitModule,
    InterviewModule,
    LstbModule,
    ChSalaryCertificateModule,
    PensionModule,
    CapitalModule,
    PrepaymentModule,
    CommuteModule,
    TaxEstimateModule,
    TaxEstimatePortsModule,
    AdvisorPortsModule,
    ReceiptModule,
    LstbScanModule,
    ChCertificateScanModule,
    AssessmentScanModule,
    TaxDocumentScanModule,
    YearHistoryModule,
    YearHistoryPortsModule,
    SubmissionModule,
    AssessmentModule,
    AccountModule,
    AssistantsModule,
    AddressModule,
    DeviceModule,
    HealthModule,
    CapabilitiesModule,
    FilingTypeComparisonModule,
    TaxClassComparisonModule,
    RentalModule,
    BusinessModule,
    BusinessReceiptModule,
    DeadlinesModule,
    TakeoverModule,
    WageTaxAllowanceModule,
    ConfirmationModule,
    UnlockModule,
    MasterDataModule,
    PrintoutModule,
    ReturnTransmissionModule,
    NoticeRetrievalModule,
    YearPreviewModule,
    YearPreviewPortsModule,
    ChildrenModule,
    LinkModule,
    HouseholdModule,
    OwlModeModule,
    ActiveTimeModule,
    RemindersModule,
    PrefillModule,
    SpeechModule,
    AdvisorModule,
    McpModule,
  ],
  // The catch-all is registered first: Nest tries the specific DomainErrorFilter before it.
  providers: [
    // First global interceptor, so the outermost one: every handler and interceptor runs as the request's user (P11).
    { provide: APP_INTERCEPTOR, useClass: DatabaseIdentityInterceptor },
    { provide: APP_INTERCEPTOR, useClass: CaseRevisionInterceptor },
    { provide: APP_INTERCEPTOR, useClass: TaxMoneyInterceptor },
    { provide: APP_FILTER, useClass: UnexpectedErrorFilter },
    { provide: APP_FILTER, useClass: DomainErrorFilter },
  ],
})
export class AppModule {}
