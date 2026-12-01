import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { type AdvisorLegalSource, type AdvisorConnection, type AdvisorConnectionState, type OwlSourceId } from '@steuereule/core'
import { OwlCardDto } from '../../owl-mode/dto/owl-mode.dto.js'
import { OWL_SOURCE_IDS, AdvisorModelFailureDto, AdvisorChatMessageDto } from '../../common/dto/advisor-chat-message.dto.js'
import { AdvisorConversationDto, AdvisorProjectDto, AdvisorContextDto } from './advisor-conversation.dto.js'
import { AdvisorNoteDto, AdvisorSituationDto } from './advisor-notes.dto.js'

/** The owl's session: what the chat shows on opening (sources, connection, conversations, notes, opening state). */

export class AdvisorLegalSourceDto implements AdvisorLegalSource {
  @ApiProperty({ type: String, enum: OWL_SOURCE_IDS, example: 'estg-9-1-4a' })
  sourceId!: OwlSourceId

  @ApiProperty({ type: String, example: '§ 9 Abs. 1 Nr. 4a EStG' })
  paragraph!: string

  @ApiProperty({ type: String, example: 'Reise- und Fahrtkosten bei Auswärtstätigkeit' })
  title!: string

  @ApiProperty({ type: String, example: 'Fahrten zu einer Fortbildungsstätte sind mit 0,30 € pro gefahrenem Kilometer absetzbar.' })
  summary!: string

  @ApiProperty({ type: String, example: '01.01.2025' })
  legalStatusDate!: string

  @ApiProperty({ type: String, example: 'https://www.gesetze-im-internet.de/estg/__9.html' })
  url!: string
}

export class AdvisorConnectionDto implements AdvisorConnection {
  @ApiProperty({ type: String, enum: ['connected', 'degraded', 'unavailable', 'rules-only'] })
  state!: AdvisorConnectionState

  @ApiProperty({ type: String, nullable: true, example: 'Gemini' })
  provider!: string | null

  @ApiProperty({ type: String, nullable: true, example: 'gemini-3.8-flash' })
  model!: string | null

  @ApiPropertyOptional({ type: () => AdvisorModelFailureDto, description: 'Why it is not connected, or only degraded.' })
  failure?: AdvisorModelFailureDto | undefined

  @ApiProperty({ type: String, format: 'date-time' })
  checkedAt!: string
}

export class AdvisorOpeningLastDto {
  @ApiProperty({ type: String })
  conversationId!: string

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: string
}

export class AdvisorOpeningStateDto {
  @ApiProperty({ type: String, enum: ['empty', 'partial', 'ready'], description: 'What the app knows about the year: nothing, not enough for an analysis, or enough.' })
  stage!: 'empty' | 'partial' | 'ready'

  @ApiProperty({ type: Boolean, description: 'True when a new conversation should open with the owl speaking first: something is entered and it changed since the last opening.' })
  shouldOpen!: boolean

  @ApiPropertyOptional({ type: () => AdvisorOpeningLastDto, nullable: true, description: 'The last opening of this year, to link to when nothing changed.' })
  lastOpening!: AdvisorOpeningLastDto | null
}

export class AdvisorSessionResponseDto {
  @ApiProperty({ type: Boolean, example: true })
  enabled!: boolean

  @ApiProperty({
    type: String,
    example: 'Hallo! Ich habe deine Akte 2025 durchgesehen. Wollen wir die offenen Punkte gemeinsam durchgehen?',
  })
  greeting!: string

  @ApiProperty({ type: [OwlCardDto] })
  openCards!: readonly OwlCardDto[]

  @ApiProperty({ type: String, description: 'The conversation these messages belong to (#481).' })
  conversationId!: string

  @ApiProperty({ type: () => [AdvisorConversationDto], description: 'Every conversation of this tax year, most recently used first.' })
  conversations!: readonly AdvisorConversationDto[]

  @ApiProperty({ type: () => [AdvisorProjectDto], description: 'Every tax year with its conversations, newest year first; the list of the sidebar (#503).' })
  projects!: readonly AdvisorProjectDto[]

  @ApiProperty({ type: () => AdvisorContextDto, description: 'How full the context of this conversation is (#481).' })
  context!: AdvisorContextDto

  @ApiProperty({ type: () => [AdvisorNoteDto], description: 'The project notes of this tax year; every conversation reads them.' })
  notes!: readonly AdvisorNoteDto[]

  @ApiProperty({ type: () => AdvisorSituationDto, description: 'The user’s own description of the situation; applies in every conversation of every year (#501).' })
  situation!: AdvisorSituationDto

  @ApiProperty({ type: [AdvisorChatMessageDto] })
  messages!: readonly AdvisorChatMessageDto[]

  @ApiProperty({ type: [String] })
  quickChips!: readonly string[]

  @ApiProperty({ type: [AdvisorLegalSourceDto] })
  legalSources!: readonly AdvisorLegalSourceDto[]
}
