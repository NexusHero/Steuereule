import { attachmentIds, letterIssues, type OfficeLetter, type ReplyAttachment } from '@steuereule/core'
import { linkControllerGet, receiptControllerList, yearDraftControllerGet, type ReceiptResponseDto } from '@steuereule/api-client'
import { storedReceiptFile } from '../../lib/receipts/storedReceiptFile'
import { pageLines, paperPdf } from '../shared/documentExport'
import { contentKey } from './folderImport'

const extensions = new Map([['application/pdf','pdf'],['image/jpeg','jpg'],['image/png','png'],['image/webp','webp']])
export type Source = ReplyAttachment & { doc: ReceiptResponseDto; extension: string }

export function canRecord(link: Awaited<ReturnType<typeof linkControllerGet>>['data']) {
  return link.filingType === 'zusammen' && !!link.personBUserId && !link.personBHasOwnAccount && !link.personBConsentPending
}

export function sources(docs: ReceiptResponseDto[], year: number, partner: boolean): Source[] {
  return docs.flatMap((doc): Source[] => {
    const extension = extensions.get(doc.mimeType ?? '')
    if (!extension || doc.duplicateOf || !doc.hasFile || doc.assignment.kind !== 'zugeordnet' || doc.assignment.taxYear !== year ||
        doc.holderTaxYear !== year || !doc.holders.length || doc.holders.some(id => id !== 'A' && !(id === 'B' && partner))) return []
    const objects = [...new Set(doc.filledFields.flatMap(f => f.taxYear === year && f.instance ? [String(f.instance)] : []))]
    return [{ id: doc.id, allowed:true, year, doc, extension, people: doc.holders, objects, kind: doc.kind ?? '' }]
  })
}

function nameOf(source: Source, i: number) {
  return 'Anlage-' + String(i+1).padStart(2,'0') + '.' + source.extension
}

export function replyPages(letter: OfficeLetter, year: number, list: Source[]) {
  const ids = attachmentIds(letter)
  const replies = letter.items.flatMap((item,i) => [
    (i+1) + '. ' + item.task, item.text, ...item.files.map(f => 'Siehe Anlage ' + (ids.indexOf(f.id)+1)), '',
  ])
  const attachments = ids.map((id,i) => {
    const source = list.find(s => s.id === id)
    if (!source) return (i+1) + '. [nicht verfügbar]'
    const points = letter.items.flatMap((task,j) => task.files.some(f => f.id === id) ? [j+1] : [])
    return nameOf(source,i) + ' · ' + (source.kind || 'Nachweis') + ' · Punkt ' + points.join(', ')
  })
  const head = [letter.office, 'Einkommensteuer ' + year, 'Aktenzeichen ' + letter.ref, '']
  return { reply: pageLines([...head,'Sehr geehrte Damen und Herren,','','zu Ihrer Anfrage nehme ich wie folgt Stellung.', '',
    ...replies, 'Mit freundlichen Grüßen', '', '_____________________________']),
    index: pageLines([...head,...(attachments.length ? attachments : ['Keine Anlagen'])]) }
}

export async function versionOf(letter: OfficeLetter, year: number, list: Source[]) {
  return contentKey(new File([JSON.stringify({year, ...replyPages(letter,year,list), files:letter.items.map(i => i.files)})], 'reply'))
}

async function currentSources(year: number, revision: number) {
  let cursor: string | undefined
  const docs: ReceiptResponseDto[] = []
  do {
    const { data } = await receiptControllerList({limit:30, ...(cursor ? {cursor} : {})})
    docs.push(...data.items)
    cursor = data.nextCursor ?? undefined
  } while (cursor)
  const [link,draft] = await Promise.all([linkControllerGet(year),yearDraftControllerGet(year,'letter',{person:'A'})])
  if (draft.data.revision !== revision) throw new Error('revision')
  return sources(docs,year,canRecord(link.data))
}

export async function verifiedOriginal(source: Source) {
  const file = await storedReceiptFile(source.doc)
  if (!file || file.type !== source.doc.mimeType || file.size !== source.doc.byteLength) throw new Error('source')
  return {file, hash: await contentKey(file)}
}

export async function buildPackage(letter: OfficeLetter, year: number, revision: number, version: string) {
  const verify = async () => {
    const list = await currentSources(year,revision)
    if (letterIssues(letter,year,list).length || await versionOf(letter,year,list) !== version) throw new Error('changed')
    return list
  }
  const list = await verify()
  const {reply,index} = replyPages(letter,year,list)
  const archive: Record<string,Uint8Array> = {
    '01-Antwort.pdf': await paperPdf('Antwort auf Ihre Anfrage',reply),
    '02-Anlagenverzeichnis.pdf': await paperPdf('Anlagenverzeichnis',index),
  }
  let bytes = 0
  for (const [i,id] of attachmentIds(letter).entries()) {
    const source = list.find(d => d.id === id)!
    bytes += source.doc.byteLength ?? 0
    if (bytes > 50_000_000) throw new RangeError()
    const {file,hash} = await verifiedOriginal(source)
    if (hash !== letter.items.flatMap(t => t.files).find(f => f.id === id)?.hash) throw new Error('changed')
    archive[nameOf(source,i)] = new Uint8Array(await file.arrayBuffer())
  }
  const {zipSync} = await import('fflate')
  const result = zipSync(archive,{level:0})
  await verify()
  return result
}
