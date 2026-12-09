import { Module } from '@nestjs/common'
import { ReturnTransmissionModule } from '../return-transmission/return-transmission.module.js'
import { SpeechModule } from '../speech/speech.module.js'
import { CapabilitiesController } from './capabilities.controller.js'

@Module({ imports: [SpeechModule, ReturnTransmissionModule], controllers: [CapabilitiesController] })
export class CapabilitiesModule {}
