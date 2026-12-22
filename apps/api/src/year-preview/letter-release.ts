import { createHash } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import { attachmentIds, letterIssues, LETTER_LIMITS, replySources, replyVersionInput, type OfficeLetter } from '@steuereule/core'
import { LinkService } from '../link/link.service.js'
import { ReceiptService } from '../receipt/receipt.service.js'

const digest = (data:string|Buffer) => createHash('sha256').update(data).digest('hex')

@Injectable()
export class LetterRelease {
  constructor(@Inject(ReceiptService) private readonly receipts:Pick<ReceiptService,'list'|'getFile'>, @Inject(LinkService) private readonly link:Pick<LinkService,'dataUser'>) {}

  async valid(userId:string,letter:OfficeLetter) {
    const ids = new Set(attachmentIds(letter))
    const docs = ids.size ? await this.receipts.list(userId) : []
    const partner = letter.items.some(i=>i.person==='B') || docs.some(doc => ids.has(doc.id) && doc.holders.includes('B'))
    if (partner) await this.link.dataUser(userId,letter.year,'B')
    const list = replySources(docs,letter.year,partner)
    if (letterIssues(letter,letter.year,list).length || letter.sent?.version !== digest(replyVersionInput(letter,list))) return false
    let size = 0
    for (const id of ids) {
      const source = list.find(s=>s.id===id)!
      size += source.doc.byteLength ?? LETTER_LIMITS.archiveBytes+1
      if (size>LETTER_LIMITS.archiveBytes) return false
      const {buffer,mimeType} = await this.receipts.getFile(userId,id)
      if (source.doc.mimeType !== mimeType || digest(buffer) !== letter.items.flatMap(i=>i.files).find(f=>f.id===id)?.hash) return false
    }
    return true
  }
}
