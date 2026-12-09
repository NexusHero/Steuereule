import { Module } from '@nestjs/common'
import { AuditModule } from '../audit/audit.module.js'
import { AuthModule } from '../auth/auth.module.js'
import { PrintoutModule } from '../printout/printout.module.js'
import { UnlockModule } from '../unlock/unlock.module.js'
import { ReturnTransmissionController } from './return-transmission.controller.js'
import { ReturnTransmissionService } from './return-transmission.service.js'
import { RETURN_TRANSMITTER } from './return-transmitter.js'
import { TRANSMISSION_RECORDS } from './transmission-records.js'
import { UnavailableReturnTransmitter } from './unavailable-return-transmitter.js'

/**
 * The electronic filing of the income tax return (ADR-0127). Built up to the edge: the transmitter is the
 * one that says ERiC is not there, and no record store is bound, so the way is not offered whatever the
 * switch says. The ERiC adapter and the table of transmissions join here.
 */
@Module({
  imports: [PrintoutModule, UnlockModule, AuditModule, AuthModule],
  controllers: [ReturnTransmissionController],
  providers: [
    ReturnTransmissionService,
    { provide: RETURN_TRANSMITTER, useFactory: () => new UnavailableReturnTransmitter() },
    { provide: TRANSMISSION_RECORDS, useValue: null },
  ],
  exports: [ReturnTransmissionService],
})
export class ReturnTransmissionModule {}
