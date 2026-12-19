import {
  classifyDocumentKind,
  decideDocumentHolder,
  extractLstbTaxYear,
  holderPerson,
  holderScopeOf,
  isHolderRef,
  otherNamedMembers,
  printedPersonNames,
  receiptFilingYear,
  type AssignmentDecision,
  type AssignmentMember,
  type DetectedDocumentKind,
  type HolderRef,
  type ReceiptReadReason,
  type ReceiptType,
  type Screen,
} from '@steuereule/core'
import { Inject, Injectable, Optional, type OnModuleInit } from '@nestjs/common'
import { DOCUMENT_STAGING, type DocumentStaging } from './document-staging.port.js'
import { DomainError, InvalidInputError, NotFoundError } from '../common/domain-error.js'
import {
  ALLOWED_RECEIPT_PARSE_MIME_TYPES,
  type AssignmentPersonDto,
  type DeviceReadFailure,
  type DocumentAssignmentDto,
  type DocumentKind,
  type ParseReceiptDto,
  type ParseReceiptResponseDto,
} from './dto/parse-receipt.dto.js'
import { AutoReceiptParseStrategy } from './parse/auto-receipt-parse.strategy.js'
import { DocumentParseRegistry } from './parse/document-parse.registry.js'
import { draftsByReceipt, duplicateDto, processingOf } from './receipt-state.js'
import { RECEIPT_REPOSITORY, type ReceiptRecord, type ReceiptRepository, type RecordReadData } from './receipt.repository.js'
import { STORAGE_PORT, type StoragePort } from '../storage/storage.port.js'

/** The reason a Beleg the device could not read is recorded with. */
const DEVICE_FAILURE_REASON: Readonly<Record<DeviceReadFailure, ReceiptReadReason>> = {
  read_failed: 'unlesbar',
  empty_text: 'kein_text',
  unsupported_file: 'nicht_unterstuetzt',
}

/** The document a mask asks for, when the client names no kind (ADR-0097 §4: the entry point only gives context). */
const MASK_EXPECTS: Partial<Record<Screen, DocumentKind>> = {
  lstb: 'lstb',
  chLohnausweis: 'chLohnausweis',
  buchung: 'geschaeftsbeleg',
  rente: 'rentenbezug',
  kapital: 'kapitalbescheinigung',
  vorauszahlung: 'vorauszahlungsbescheid',
}

/**
 * Entry point of `POST /v1/belege/parse`, the one ingest use case of every entry point (ADR-0097 §4):
 * validates the payload, checks that a referenced Beleg belongs to the caller, dispatches to the strategy
 * for the document, and writes what the read found out on the Beleg (its read facts and its date), so its
 * processing state can be derived. Zero-Write: strategies only stage advisor proposals, never domain values.
 */
@Injectable()
export class ReceiptParseService implements OnModuleInit {
  constructor(
    @Inject(DocumentParseRegistry) private readonly registry: DocumentParseRegistry,
    @Inject(AutoReceiptParseStrategy) private readonly autoStrategy: AutoReceiptParseStrategy,
    @Inject(RECEIPT_REPOSITORY) private readonly receiptRepository: ReceiptRepository,
    /** The household, to tell whose a document is (ADR-0092). Without it every document is read as before. */
    @Optional() @Inject(DOCUMENT_STAGING) private readonly staging?: DocumentStaging,
    /** The content keys of stored files, to tell a duplicate upload (ADR-0097 §7). Without it none is one. */
    @Optional() @Inject(STORAGE_PORT) private readonly storage?: StoragePort,
  ) {}

  onModuleInit(): void {
    this.registry.register(this.autoStrategy)
  }

  async parseReceipt(userId: string, dto: ParseReceiptDto): Promise<ParseReceiptResponseDto> {
    // Without text from the device there is nothing to validate: the failure itself is what is recorded.
    if (dto.deviceReadFailure === undefined) this.assertValidPayload(dto)
    const owned = dto.receiptId ? await this.receiptRepository.findByIdForUser(userId, dto.receiptId) : null
    if (dto.receiptId && owned === null) {
      throw new NotFoundError('BELEG_NOT_FOUND', `Beleg "${dto.receiptId}" does not exist for this account.`)
    }
    if (dto.deviceReadFailure !== undefined) return this.recordDeviceFailure(userId, owned, dto.deviceReadFailure, dto.inChat === true ? dto.taxYear : null)

    // The same file again (ADR-0097 §7): read, so it is filed, but its drafts stay with the first upload.
    // Only an upload that was read to a result holds drafts to stay with: a first upload whose „Für wen?“
    // never got an answer left nothing, and its copy was refused as a duplicate for good (real-data run).
    const original = owned !== null && dto.allowDuplicate !== true ? await this.originalOf(userId, owned.id) : null
    // Once uploaded, only the file name on the owned record may supply a category hint.
    const readDto = { ...dto, fileName: owned?.fileName ?? dto.fileName, ...(original !== null ? { stageDraft: false } : {}) }
    let response: ParseReceiptResponseDto
    try {
      response = await this.read(userId, readDto, owned)
    } catch (error) {
      // A request the user can correct (an unknown person, an unsupported kind) is no read; a crash is.
      if (owned !== null && !(error instanceof DomainError)) {
        await this.receiptRepository.recordRead(userId, owned.id, { outcome: 'fehler', reason: 'lesefehler', draftsTaxYear: null })
      }
      throw error
    }

    const draftsTaxYear = response.draftsTaxYear ?? (stagedAnything(response) ? dto.taxYear : null)
    const filedInTaxYear = draftsTaxYear !== null && draftsTaxYear !== dto.taxYear ? draftsTaxYear : null
    const done: ParseReceiptResponseDto = { ...response, draftsTaxYear, filedInTaxYear, noValuesReason: response.noValuesReason ?? null, duplicateOf: duplicateDto(original ?? undefined) }
    if (owned === null) return { ...done, processing: null }
    const read = readFactsOf(owned, dto, done, original !== null)
    // An upload in the chat of a year belongs to that year (real-data run 4), whatever the read found.
    const chatYear = chatYearOf(owned, dto, done)
    const facts = read !== null && chatYear !== null && read.taxYear === undefined ? { ...read, taxYear: chatYear } : read
    let recorded = facts === null ? owned : ((await this.receiptRepository.recordRead(userId, owned.id, facts)) ?? owned)
    // Nothing was read yet („Für wen?“): the read is not recorded, the year is.
    if (facts === null && chatYear !== null) recorded = (await this.receiptRepository.setAssignment(userId, owned.id, { taxYear: chatYear, proposalDismissed: false })) ?? recorded
    return { ...done, filedInTaxYear: reportedFilingYear(filedInTaxYear, facts, recorded, dto.taxYear), processing: await this.processingNow(userId, recorded) }
  }

  /** The device could not produce text: nothing to read, and the Beleg says so instead of staying „neu“. */
  private async recordDeviceFailure(userId: string, owned: ReceiptRecord | null, failure: DeviceReadFailure, chatYear: number | null): Promise<ParseReceiptResponseDto> {
    if (owned === null) throw new InvalidInputError('RECEIPT_ID_REQUIRED', '"deviceReadFailure" needs the "receiptId" of the stored Beleg.')
    // Uploaded in the chat of a year: nothing could be read to name another one, so it is that year's.
    const year = chatYear !== null && owned.taxYear == null ? { taxYear: chatYear } : {}
    const recorded = (await this.receiptRepository.recordRead(userId, owned.id, { outcome: 'fehler', reason: DEVICE_FAILURE_REASON[failure], draftsTaxYear: null, ...year })) ?? owned
    return {
      mode: 'deterministic_fallback',
      securityBlocked: false,
      parsed: { vendorCategory: 'sonstiges', receiptDate: null, amountEur: null, suggestedScreen: null, suggestedField: null, suggestedValue: null, summary: 'Beleg nicht lesbar.', taxYear: null },
      stagedAction: null,
      assistantMessage: null,
      draftsTaxYear: null,
      filedInTaxYear: null,
      noValuesReason: null,
      duplicateOf: null,
      processing: await this.processingNow(userId, recorded),
    }
  }

  private async originalOf(userId: string, receiptId: string): Promise<ReceiptRecord | null> {
    if (this.storage === undefined) return null
    const keys = await this.storage.listContentKeys(userId)
    const key = keys.find(k => k.receiptId === receiptId)?.contentMac
    if (!key) return null
    const matches = new Set(keys.filter(k => k.contentMac === key).map(k => k.receiptId))
    if (matches.size < 2) return null
    // The first upload may never have been read. The first successful account-local read
    // owns the drafts even if two more copies were uploaded after the interrupted one.
    const original = (await this.receiptRepository.findAllForUser(userId))
      .filter(record => matches.has(record.id) && record.readOutcome === 'werte')
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())[0]
    return original && original.id !== receiptId ? original : null
  }

  private async processingNow(userId: string, record: ReceiptRecord) {
    const drafts = draftsByReceipt((await this.staging?.receiptDrafts(userId)) ?? []).get(record.id) ?? []
    return { ...processingOf(record, drafts) }
  }

  /** Routes the text to its reader and decides whose the document is (ADR-0092) before it is read. */
  private async read(userId: string, dto: ParseReceiptDto, owned: ReceiptRecord | null): Promise<ParseReceiptResponseDto> {
    // A Beleg filed as a business receipt goes to its reader, with the direction the upload recorded.
    const business = owned !== null && (owned.kind === 'Geschaeftsbeleg' || owned.direction != null) && (dto.kind === undefined || dto.kind === 'auto')
    const kind = business ? 'geschaeftsbeleg' : this.kindFor(dto)
    const strategy = this.registry.resolve(kind)
    if (strategy === null) {
      throw new InvalidInputError('RECEIPT_KIND_UNSUPPORTED', `Belegart "${kind}" wird nicht unterstützt.`)
    }

    // Business receipts use the explicitly selected book, including its person (ADR-0101).
    if (kind === 'geschaeftsbeleg') {
      if (owned !== null && (owned.kind === undefined || owned.kind === null || owned.kind === 'Sonstiges')) await this.receiptRepository.setKind(userId, owned.id, 'Geschaeftsbeleg')
      return strategy.parse(userId, { ...dto, direction: dto.direction ?? owned?.direction ?? 'ausgabe' })
    }

    // The Belege inbox files by kind: what the reader recognised is written back, so the tab does not show it as „Sonstiges“.
    await this.rememberRecognisedKind(userId, owned, kind, dto.rawText ?? '')

    // Whose the document is (ADR-0092): one rule for the masks, the Belege tab and the chat.
    const rawText = dto.rawText ?? ''
    const scope = holderScopeOf(kind as DetectedDocumentKind, rawText)
    if (this.staging === undefined || scope === 'none') return strategy.parse(userId, dto)
    const members = await this.staging.householdMembers(userId, dto.taxYear)
    const chosen = dto.holder ?? dto.person
    const area = dto.area
    for (const ref of [chosen, area]) {
      if (ref !== undefined && (!isHolderRef(ref) || !members.some((m) => m.ref === ref))) {
        throw new InvalidInputError('BELEG_HOLDER_UNKNOWN', `"${ref}" is nobody of this household in ${dto.taxYear}.`)
      }
    }
    const printed = printedPersonNames(kind as DetectedDocumentKind, rawText)
    const decision = decideDocumentHolder({
      scope,
      members,
      printed,
      rawText,
      ...(chosen !== undefined ? { chosen: chosen as HolderRef } : {}),
      ...(area !== undefined ? { area: area as HolderRef } : {}),
    })
    if (decision.kind === 'ask') return askWhose(decision, members)

    const holder = decision.holder
    const response = await strategy.parse(userId, { ...dto, person: holderPerson(holder), holder })
    const recordAssignment = async () => {
      const holderYear = response.draftsTaxYear ?? dto.taxYear
      const linked = owned?.holderTaxYear === holderYear ? [...(owned.holders ?? [])] : []
      const holders = dto.alsoFor === true ? [...linked.filter((h) => h !== holder), holder] : [holder, ...linked.slice(1).filter((h) => h !== holder)]
      if (owned !== null) await this.receiptRepository.setHolders(userId, owned.id, holders, holderYear)
      const assignment: DocumentAssignmentDto = {
        holder: personDto(holder, members),
        question: null,
        alsoFor: otherNamedMembers(scope, printed, members, holder, holders, rawText).map((ref) => personDto(ref, members)),
      }
      return assignment
    }
    const assignment = await recordAssignment()
    return { ...response, assignment }
  }

  /**
   * The reader for the text. An explicit `kind` forces one. Otherwise a German LStB, a Swiss salary
   * certificate, pension statement or premium letter goes to its own reader, which reads all its figures
   * instead of one field; a text no reader claims goes to the one the entry point expects, else the generic one.
   */
  private kindFor(dto: ParseReceiptDto): DocumentKind {
    const requested = dto.kind ?? 'auto'
    if (requested !== 'auto') return requested
    const detected = classifyDocumentKind(dto.rawText ?? '')
    if (detected !== 'auto' && this.registry.resolve(detected)) return detected
    const expected = dto.expectedKind ?? (dto.mask !== undefined ? MASK_EXPECTS[dto.mask] : undefined)
    return expected !== undefined && this.registry.resolve(expected) ? expected : 'auto'
  }

  /** Never overwrites a kind the user chose: only an unclassified (null) or generic (Sonstiges) Beleg takes the recognised one. */
  private async rememberRecognisedKind(userId: string, owned: ReceiptRecord | null, kind: string, rawText: string): Promise<void> {
    if (owned === null || (owned.kind !== undefined && owned.kind !== 'Sonstiges')) return
    const recognised = receiptKindOfDocument(kind === 'auto' ? classifyDocumentKind(rawText) : (kind as DetectedDocumentKind))
    if (recognised !== null) await this.receiptRepository.setKind(userId, owned.id, recognised)
  }

  private assertValidPayload(dto: ParseReceiptDto): void {
    if (dto.mimeType && !ALLOWED_RECEIPT_PARSE_MIME_TYPES.includes(dto.mimeType)) {
      throw new InvalidInputError('RECEIPT_MIME_INVALID', 'Ungültiger Dateityp (erlaubt sind JPEG, PNG, WebP oder PDF).')
    }
    if (!dto.rawText?.trim() && !dto.fileName.trim()) {
      throw new InvalidInputError('RECEIPT_EMPTY', 'Bitte gib einen Belegtext an.')
    }
  }
}

/**
 * The chat's tax year for a Beleg uploaded there (`inChat`), or null: when the Beleg has a year already
 * (the user's, or the one its drafts went to), or when the document itself names another year — then the
 * Belege tab asks as before. The year a reader found on the document, or for a question asked before any
 * read, the year an LStB prints in its header.
 */
function chatYearOf(owned: ReceiptRecord, dto: ParseReceiptDto, response: ParseReceiptResponseDto): number | null {
  if (dto.inChat !== true || owned.taxYear != null || response.draftsTaxYear != null) return null
  const named =
    response.lstb?.taxYearOnDocument ??
    response.chLohnausweis?.taxYearOnDocument ??
    response.chLetter?.taxYearOnDocument ??
    response.assessmentNotice?.taxYearOnDocument ??
    response.parsed.taxYear ??
    (askedWhose(response) ? extractLstbTaxYear(dto.rawText ?? '') : null)
  return named === null || named === dto.taxYear ? dto.taxYear : null
}

/** A bank certificate can be filed in another year without producing any drafts. */
function reportedFilingYear(draftYear: number | null, facts: RecordReadData | null, recorded: ReceiptRecord, openYear: number) {
  if (facts?.reason === 'bankliste' && recorded.taxYear != null && recorded.taxYear !== openYear) return recorded.taxYear
  return draftYear
}

/** Whether the read staged any draft (the drafts of a document come as one owl message). */
function stagedAnything(response: ParseReceiptResponseDto): boolean {
  return response.stagedAction != null || (response.assistantMessage?.meta?.actions?.length ?? 0) > 0 || response.assistantMessage?.meta?.action != null
}

/** The reader stopped to ask whose the document is: nothing was read yet, so nothing is recorded. */
function askedWhose(response: ParseReceiptResponseDto): boolean {
  return response.assignment?.question != null || [response.lstb, response.chLohnausweis, response.chLetter].some((r) => r != null && r.personUnclear && r.stagedActionIds.length === 0)
}

/** Another person's document whose own account B keeps (ADR-0054): nothing for this return. */
function otherAccount(response: ParseReceiptResponseDto): boolean {
  return [response.lstb, response.chLohnausweis, response.chLetter].some((r) => r != null && r.personNotRecordable)
}


/**
 * What this read found out (ADR-0097 §2), or null when it decided nothing: the reader asked whose the
 * document is, or the client only peeked (`stageDraft: false`) without asking for its values.
 */
function readFactsOf(owned: ReceiptRecord, dto: ParseReceiptDto, response: ParseReceiptResponseDto, duplicate: boolean): RecordReadData | null {
  if (askedWhose(response)) return null
  // The year the drafts went to becomes the Beleg's year; a year the user chose stays (ADR-0097 §5).
  if (response.draftsTaxYear != null) {
    return { outcome: 'werte', reason: null, draftsTaxYear: response.draftsTaxYear, ...(owned.taxYear == null ? { taxYear: response.draftsTaxYear } : {}) }
  }
  if (duplicate) return { outcome: 'nichts', reason: 'dublette', draftsTaxYear: null }
  if (dto.stageDraft === false) return null
  const reason: ReceiptReadReason = otherAccount(response) ? 'anderes_konto' : (response.noValuesReason ?? (response.securityBlocked ? 'blockiert' : 'nichts_erkannt'))
  // A certificate remains selectable in its year's bank list even when that list owns the totals.
  if (reason === 'bankliste' && owned.taxYear == null) {
    const taxYear = receiptFilingYear(response.taxDocument?.taxYearOnDocument ?? response.parsed.taxYear, dto.taxYear)
    if (taxYear !== null) return { outcome: 'nichts', reason, draftsTaxYear: null, taxYear }
  }
  return { outcome: 'nichts', reason, draftsTaxYear: null }
}

/**
 * The Beleg kind that honestly describes a recognised document, or null when none of the stored kinds does:
 * an employer's premium letter is not an insurer's statement.
 */
export function receiptKindOfDocument(detected: DetectedDocumentKind): ReceiptType | null {
  switch (detected) {
    case 'lstb':
      return 'Lohnsteuerbescheinigung'
    case 'chLohnausweis':
      return 'Lohnausweis'
    case 'chPensionskasse':
      return 'Pensionskasse'
    case 'chKrankenkasse':
      return 'Krankenkasse'
    case 'steuerbescheid':
      return 'Steuerbescheid'
    case 'rentenbezug':
      return 'Rentenbezugsmitteilung'
    case 'kapitalbescheinigung':
      return 'Steuerbescheinigung'
    default:
      return null
  }
}

function personDto(ref: HolderRef, members: readonly AssignmentMember[]): AssignmentPersonDto {
  return { holder: ref, name: members.find((m) => m.ref === ref)?.firstName ?? null }
}

/** Nothing is read or staged yet: the user says whose the document is first. */
function askWhose(decision: Extract<AssignmentDecision, { kind: 'ask' }>, members: readonly AssignmentMember[]): ParseReceiptResponseDto {
  const summary =
    decision.reason === 'confirmSelf' && decision.printedName !== null
      ? `Der Beleg lautet auf ${decision.printedName}. Bist du das?`
      : decision.reason === 'contradiction' && decision.area !== null
        ? `Der Beleg lautet auf ${decision.printedName ?? 'jemand anderen'}, du bist bei ${members.find((m) => m.ref === decision.area)?.firstName ?? 'dir'} – für wen?`
        : decision.reason === 'unknown' && decision.printedName !== null
          ? `Der Beleg lautet auf ${decision.printedName}. Für wen ist er?`
          : 'Für wen ist dieser Beleg?'
  return {
    mode: 'deterministic_fallback',
    securityBlocked: false,
    parsed: { vendorCategory: 'sonstiges', receiptDate: null, amountEur: null, suggestedScreen: null, suggestedField: null, suggestedValue: null, summary, taxYear: null },
    stagedAction: null,
    assistantMessage: null,
    assignment: {
      holder: null,
      question: {
        reason: decision.reason,
        options: decision.options.map((ref) => personDto(ref, members)),
        preselected: decision.preselected,
        printedName: decision.printedName,
        area: decision.area === null ? null : personDto(decision.area, members),
        offerCreate: [...decision.offerCreate],
      },
      alsoFor: [],
    },
  }
}

/** A Swiss salary certificate, by the same rule the app uses to route an upload. */
export function looksLikeChSalaryCertificate(rawText: string | undefined): boolean {
  return classifyDocumentKind(rawText ?? '') === 'chLohnausweis'
}
