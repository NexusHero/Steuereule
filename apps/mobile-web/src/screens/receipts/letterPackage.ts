import { appResources } from '../../i18n/resources'
import { readReceiptInbox } from '../../lib/receipts/useReceiptInbox'
import { LETTER_LIMITS, replySources, replyVersionInput, attachmentIds, letterIssues, type OfficeLetter, type ReplyAttachment } from '@steuereule/core'
import { linkControllerGet, yearDraftControllerGet, type ReceiptResponseDto } from '@steuereule/api-client'
import { storedReceiptFile } from '../../lib/receipts/storedReceiptFile'
import { pageLines, paperPdf } from '../shared/documentExport'
import { contentKey, fileBytes } from './folderImport'

// The recipient is a German tax office, independent of the interface language.
export const replyCopy = appResources.de.app.officeMail

export type Source = ReplyAttachment & { doc: ReceiptResponseDto; extension: string }

export function canRecord(link: Awaited<ReturnType<typeof linkControllerGet>>['data']) {
  return link.filingType === 'zusammen' && !!link.personBUserId && !link.personBHasOwnAccount && !link.personBConsentPending
}

export const sources = replySources<ReceiptResponseDto>

function nameOf(source: Source, i: number) {
  return 'Anlage-' + String(i+1).padStart(2,'0') + '.' + source.extension
}

export function replyPages(letter: OfficeLetter, year: number, list: Source[]) {
  const ids = attachmentIds(letter)
  const replies = letter.items.flatMap((item,i) => [
    (i+1) + '. ' + item.task, item.text, ...item.files.map(f => replyCopy.pdfSee + ' ' + (ids.indexOf(f.id)+1)), '',
  ])
  const attachments = ids.map((id,i) => {
    const source = list.find(s => s.id === id)
    if (!source) return (i+1) + '. ' + replyCopy.pdfUnavailable
    const points = letter.items.flatMap((task,j) => task.files.some(f => f.id === id) ? [j+1] : [])
    return nameOf(source,i) + ' · ' + (source.kind || replyCopy.pdfProof) + ' · ' + replyCopy.pdfPoint + ' ' + points.join(', ')
  })
  const head = [letter.office, replyCopy.pdfIncome + ' ' + year, replyCopy.pdfReference + ' ' + letter.ref, '']
  return { reply: pageLines([...head,replyCopy.pdfDear,'',replyCopy.pdfIntro, '',
    ...replies, replyCopy.pdfClosing, '', '_____________________________']),
    index: pageLines([...head,...(attachments.length ? attachments : [replyCopy.pdfNone])]) }
}

export async function versionOf(letter: OfficeLetter, year: number, list: Source[]) {
  if (letter.year !== year) throw new RangeError()
  return contentKey(new File([replyVersionInput(letter,list)], 'reply'))
}

async function currentSources(year: number, revision: number, requiresPartner:boolean) {
  const docs = await readReceiptInbox()
  const [link,draft] = await Promise.all([linkControllerGet(year),yearDraftControllerGet(year,'letter',{person:'A'})])
  if (draft.data.revision !== revision) throw new Error('revision')
  const partner = canRecord(link.data)
  if (requiresPartner && !partner) throw new Error('changed')
  return sources(docs,year,partner)
}

export async function verifiedOriginal(source: Source) {
  const file = await storedReceiptFile(source.doc)
  if (!file || file.type !== source.doc.mimeType || file.size !== source.doc.byteLength) throw new Error('source')
  return {file, hash: await contentKey(file)}
}

export async function buildPackage(letter: OfficeLetter, year: number, revision: number, version: string) {
  const verify = async () => {
    const list = await currentSources(year,revision,letter.items.some(i=>i.person==='B'))
    if (letterIssues(letter,year,list).length || await versionOf(letter,year,list) !== version) throw new Error('changed')
    return list
  }
  const list = await verify()
  const {reply,index} = replyPages(letter,year,list)
  const archive: Record<string,Uint8Array> = {
    '01-Antwort.pdf': await paperPdf(replyCopy.pdfTitle,reply),
    '02-Anlagenverzeichnis.pdf': await paperPdf(replyCopy.pdfTable,index),
  }
  let bytes = 0
  for (const [i,id] of attachmentIds(letter).entries()) {
    const source = list.find(d => d.id === id)!
    bytes += source.doc.byteLength ?? 0
    if (bytes > LETTER_LIMITS.archiveBytes) throw new RangeError()
    const {file,hash} = await verifiedOriginal(source)
    if (hash !== letter.items.flatMap(t => t.files).find(f => f.id === id)?.hash) throw new Error('changed')
    archive[nameOf(source,i)] = new Uint8Array(await fileBytes(file))
  }
  const {zipSync} = await import('fflate')
  const result = zipSync(archive,{level:0})
  await verify()
  return result
}
